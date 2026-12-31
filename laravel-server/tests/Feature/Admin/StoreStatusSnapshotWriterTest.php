<?php

namespace Tests\Feature\Admin;

use App\Models\DeviceQueueReport;
use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use App\Models\Subscription;
use App\Models\User;
use App\Services\Admin\AdminStoreDeletionService;
use App\Services\Admin\StoreStatus\StoreStatusSnapshotWriter;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Once;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class StoreStatusSnapshotWriterTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-24 12:00:00', 'UTC'));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function owner(?array $subscription = ['is_trial' => false, 'end_date' => '+30 days']): User
    {
        $owner = User::create([
            'first_name' => 'Owner', 'last_name' => 'Test', 'email' => 'owner-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);

        if ($subscription !== null) {
            Subscription::create([
                'user_id' => $owner->id, 'plan_name' => 'pro', 'license_key' => 'LIC-'.uniqid(), 'status' => $subscription['status'] ?? 'active',
                'is_trial' => $subscription['is_trial'], 'start_date' => now()->subDays(60),
                'end_date' => Carbon::parse($subscription['end_date']),
            ]);
        }

        return $owner;
    }

    private function store(User $owner, array $attributes = []): Store
    {
        $store = Store::create(array_merge([
            'user_id' => $owner->id, 'name' => 'Store '.uniqid(), 'device_id' => 'DRX-'.uniqid(),
            'currency' => 'NGN', 'last_sync_at' => now()->subHour(),
        ], $attributes));
        $store->forceFill(['created_at' => $attributes['created_at'] ?? now()->subDays(60)])->save();
        StoreStatusSnapshot::whereKey($store->id)->delete();

        return $store->fresh();
    }

    private function sale(Store $store, Carbon $at, array $over = []): void
    {
        DB::table('sales')->insert(array_merge([
            'id' => (string) Str::uuid(), 'store_id' => $store->id, 'transaction_number' => 'TXN-'.uniqid(),
            'cashier_id' => $store->user_id, 'total_amount' => 1000, 'amount_paid' => 1000,
            'payment_method' => 'cash', 'created_at' => $at, 'updated_at' => $at,
        ], $over));
    }

    private function selling(Store $store): Store
    {
        $this->sale($store, now()->subDay());

        return $store;
    }

    private function writer(): StoreStatusSnapshotWriter
    {
        return app(StoreStatusSnapshotWriter::class);
    }

    private function rank(Store $store): int
    {
        return $this->writer()->refresh($store)->needs_rank;
    }

    #[Test]
    public function it_stores_everything_the_list_reads_for_a_failing_store(): void
    {
        $store = $this->store($this->owner());
        DeviceQueueReport::create([
            'store_id' => $store->id, 'device_id' => 'DRX-Q1', 'queue_depth' => 9,
            'stuck_count' => 4, 'stuck_items' => [], 'reported_at' => now()->subMinutes(5),
        ]);
        $this->sale($store, now()->subDays(2));
        $this->sale($store, now()->subDays(29));
        $this->sale($store, now()->subDays(31));
        $this->sale($store, now()->subDay(), ['deleted_at' => now()]);

        $this->writer()->refresh($store);

        $snapshot = StoreStatusSnapshot::findOrFail($store->id);
        $raw = DB::table('store_status_snapshots')->where('store_id', $store->id)->first();

        $this->assertSame(
            ['sync_failing', 'stuck', 1, 4, 1, 2],
            [$snapshot->operating_status, $snapshot->sync_level, $snapshot->needs_rank, $snapshot->stuck_changes, $snapshot->attention_devices, $snapshot->sales_30d_count],
        );
        $this->assertSame(
            ['2026-12-24 11:00:00', '2026-12-22 12:00:00', '2026-12-24 12:00:00'],
            [$raw->contact_at, $raw->last_sale_at, $raw->computed_at],
        );
    }

    #[Test]
    public function a_refresh_still_writes_before_the_list_columns_migration_has_run(): void
    {
        $store = $this->store($this->owner());
        Schema::table('store_status_snapshots', fn (Blueprint $table) => $table->dropColumn(['sales_30d_amount', 'products_count', 'stock_at_cost', 'plan_name', 'plan_state', 'plan_ends_at', 'plan_is_trial']));
        Once::flush();

        $this->writer()->refresh($store);

        $this->assertSame('quiet', DB::table('store_status_snapshots')->where('store_id', $store->id)->value('operating_status'));
    }

    #[Test]
    public function it_stores_the_plan_the_resolver_gives_so_the_plan_filter_agrees_with_the_cell(): void
    {
        $trialing = $this->writer()->refresh($this->store($this->owner(['is_trial' => true, 'end_date' => '+2 days'])));
        $lapsed = $this->writer()->refresh($this->store($this->owner(['is_trial' => false, 'end_date' => '-5 days'])));
        $none = $this->writer()->refresh($this->store($this->owner(null)));

        $this->assertSame(['pro', 'trialing', '2026-12-26 12:00:00', true], [$trialing->plan_name, $trialing->plan_state, $trialing->plan_ends_at?->toDateTimeString(), $trialing->plan_is_trial]);
        $this->assertSame(['pro', 'lapsed', '2026-12-19 12:00:00', false], [$lapsed->plan_name, $lapsed->plan_state, $lapsed->plan_ends_at?->toDateTimeString(), $lapsed->plan_is_trial]);
        $this->assertSame(['free', 'none', null, false], [$none->plan_name, $none->plan_state, $none->plan_ends_at, $none->plan_is_trial]);
    }

    #[Test]
    public function refreshing_again_updates_the_one_row(): void
    {
        $store = $this->store($this->owner());
        $this->writer()->refresh($store);
        $this->sale($store, now()->subHour());
        Carbon::setTestNow(now()->addMinutes(3));

        $snapshot = $this->writer()->refresh($store);

        $this->assertSame(1, StoreStatusSnapshot::count());
        $this->assertSame([1, 'selling'], [$snapshot->sales_30d_count, $snapshot->operating_status]);
        $this->assertSame('2026-12-24 12:03:00', DB::table('store_status_snapshots')->value('computed_at'));
        $this->assertSame($snapshot->store_id, $store->statusSnapshot->store_id);
    }

    #[Test]
    public function an_overdue_or_lapsed_owner_and_a_quiet_store_rank_second(): void
    {
        $this->assertSame(2, $this->rank($this->selling($this->store($this->owner(['is_trial' => false, 'end_date' => '-12 hours'])))));
        $this->assertSame(2, $this->rank($this->selling($this->store($this->owner(['is_trial' => false, 'end_date' => '-5 days'])))));
        $this->assertSame(2, $this->rank($this->selling($this->store($this->owner(['is_trial' => false, 'end_date' => '+5 days', 'status' => 'expired'])))));

        $quiet = $this->store($this->owner());
        $this->sale($quiet, now()->subDays(6));
        $this->assertSame(2, $this->rank($quiet));
    }

    #[Test]
    public function offline_ranks_second_only_after_two_days(): void
    {
        $long = $this->selling($this->store($this->owner(), ['last_sync_at' => now()->subHours(49)]));
        $short = $this->selling($this->store($this->owner(), ['last_sync_at' => now()->subHours(47)]));
        $never = $this->store($this->owner(), ['last_sync_at' => null, 'created_at' => now()->subDays(3)]);

        $this->assertSame('offline', $this->writer()->refresh($short)->operating_status);
        $this->assertSame([2, 4, 2], [$this->rank($long), $this->rank($short), $this->rank($never)]);
    }

    #[Test]
    public function a_trial_ending_within_three_days_and_a_slow_setup_rank_third(): void
    {
        $this->assertSame(3, $this->rank($this->selling($this->store($this->owner(['is_trial' => true, 'end_date' => '+2 days'])))));
        $this->assertSame(4, $this->rank($this->selling($this->store($this->owner(['is_trial' => true, 'end_date' => '+4 days'])))));
        $this->assertSame(3, $this->rank($this->store($this->owner(), ['created_at' => now()->subDays(4)])));
        $this->assertSame(4, $this->rank($this->store($this->owner(), ['created_at' => now()->subDays(2)])));
        $this->assertSame(4, $this->rank($this->selling($this->store($this->owner(null)))));
    }

    #[Test]
    public function a_never_paid_lapse_or_a_long_silence_stops_needing_you_after_thirty_days(): void
    {
        $this->assertSame(4, $this->rank($this->selling($this->store($this->owner(['is_trial' => true, 'end_date' => '-40 days'])))));
        $this->assertSame(2, $this->rank($this->selling($this->store($this->owner(['is_trial' => true, 'end_date' => '-10 days'])))));
        $this->assertSame(2, $this->rank($this->selling($this->store($this->owner(['is_trial' => false, 'end_date' => '-40 days'])))));

        $dormant = $this->selling($this->store($this->owner(), ['last_sync_at' => now()->subDays(31)]));
        $abandoned = $this->store($this->owner(), ['last_sync_at' => null, 'created_at' => now()->subDays(40)]);
        $this->assertSame('offline', $this->writer()->refresh($dormant)->operating_status);
        $this->assertSame([4, 4], [$this->rank($dormant), $this->rank($abandoned)]);
        $this->assertSame(2, $this->rank($this->selling($this->store($this->owner(), ['last_sync_at' => now()->subDays(29)]))));
    }

    #[Test]
    public function exactly_forty_eight_hours_or_exactly_thirty_days_silent_does_not_need_you(): void
    {
        $justOverTwoDays = $this->selling($this->store($this->owner(), ['last_sync_at' => now()->subHours(48)->subSecond()]));
        $exactlyTwoDays = $this->selling($this->store($this->owner(), ['last_sync_at' => now()->subHours(48)]));
        $justUnderThirtyDays = $this->selling($this->store($this->owner(), ['last_sync_at' => now()->subDays(30)->addSecond()]));
        $exactlyThirtyDays = $this->selling($this->store($this->owner(), ['last_sync_at' => now()->subDays(30)]));

        $this->assertSame(
            [2, 4, 2, 4],
            [$this->rank($justOverTwoDays), $this->rank($exactlyTwoDays), $this->rank($justUnderThirtyDays), $this->rank($exactlyThirtyDays)],
        );
    }

    #[Test]
    public function a_never_paid_lapse_needs_you_only_while_it_ended_under_thirty_days_ago(): void
    {
        $this->assertSame(2, $this->rank($this->selling($this->store($this->owner(['is_trial' => true, 'end_date' => '-30 days +1 second'])))));
        $this->assertSame(4, $this->rank($this->selling($this->store($this->owner(['is_trial' => true, 'end_date' => '-30 days'])))));
    }

    #[Test]
    public function the_dormant_cut_off_follows_the_configured_age(): void
    {
        config(['store_status.needs_you_max_age_days' => 10]);

        $this->assertSame(4, $this->rank($this->selling($this->store($this->owner(), ['last_sync_at' => now()->subDays(11)]))));
        $this->assertSame(2, $this->rank($this->selling($this->store($this->owner(), ['last_sync_at' => now()->subDays(9)]))));
        $this->assertSame(4, $this->rank($this->selling($this->store($this->owner(['is_trial' => true, 'end_date' => '-11 days'])))));
        $this->assertSame(2, $this->rank($this->selling($this->store($this->owner(['is_trial' => true, 'end_date' => '-9 days'])))));
    }

    #[Test]
    public function demo_and_suspended_stores_never_need_you(): void
    {
        $demo = $this->store($this->owner(['is_trial' => false, 'end_date' => '-5 days']), ['is_demo' => true]);
        DeviceQueueReport::create([
            'store_id' => $demo->id, 'device_id' => 'DRX-Q1', 'queue_depth' => 9,
            'stuck_count' => 4, 'stuck_items' => [], 'reported_at' => now()->subMinutes(5),
        ]);
        $suspended = $this->store($this->owner(), ['status' => 'Suspended']);
        $this->sale($suspended, now()->subDays(6));

        $this->assertSame(['sync_failing', 4], [$this->writer()->refresh($demo)->operating_status, $this->rank($demo)]);
        $this->assertSame(['quiet', 4], [$this->writer()->refresh($suspended)->operating_status, $this->rank($suspended)]);
    }

    #[Test]
    public function refreshing_an_owner_reaches_every_store_they_own_and_no_other(): void
    {
        $owner = $this->owner();
        $first = $this->store($owner);
        $archived = $this->store($owner);
        $archived->delete();
        $stranger = $this->store($this->owner());

        $this->assertSame(2, $this->writer()->refreshForOwner($owner));
        $this->assertEqualsCanonicalizing([$first->id, $archived->id], StoreStatusSnapshot::pluck('store_id')->all());
        $this->assertNull(StoreStatusSnapshot::find($stranger->id));
    }

    #[Test]
    public function a_due_refresh_waits_five_minutes(): void
    {
        $store = $this->store($this->owner());

        $this->assertTrue($this->writer()->refreshIfDue($store->id));
        Carbon::setTestNow(now()->addMinutes(4)->addSeconds(59));
        $this->assertFalse($this->writer()->refreshIfDue($store->id));
        $this->assertSame('2026-12-24 12:00:00', DB::table('store_status_snapshots')->value('computed_at'));

        Carbon::setTestNow(now()->addSecond());
        $this->assertTrue($this->writer()->refreshIfDue($store->id));
        $this->assertSame('2026-12-24 12:05:00', DB::table('store_status_snapshots')->value('computed_at'));
        $this->assertFalse($this->writer()->refreshIfDue((string) Str::uuid()));
    }

    #[Test]
    public function purging_a_store_removes_its_snapshot(): void
    {
        $owner = $this->owner();
        $keep = $this->store($owner);
        $purge = $this->store($owner);
        $this->writer()->refresh($keep);
        $this->writer()->refresh($purge);
        $admin = User::create([
            'first_name' => 'Admin', 'last_name' => 'Test', 'email' => 'admin-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'super_admin',
        ]);

        app(AdminStoreDeletionService::class)->purgeStore($purge->id, $admin);

        $this->assertSame([$keep->id], StoreStatusSnapshot::pluck('store_id')->all());
    }
}
