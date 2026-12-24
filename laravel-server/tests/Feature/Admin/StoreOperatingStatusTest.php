<?php

namespace Tests\Feature\Admin;

use App\Models\DeviceQueueReport;
use App\Models\Store;
use App\Models\User;
use App\Models\UserDevice;
use App\Services\Admin\StoreStatus\StoreOperatingStatus;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class StoreOperatingStatusTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-24 12:00:00', 'UTC'));

        $this->owner = User::create([
            'first_name' => 'Owner', 'last_name' => 'Test',
            'email' => 'owner-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function store(array $attributes = []): Store
    {
        $store = Store::create(array_merge([
            'user_id' => $this->owner->id, 'name' => 'Store '.uniqid(),
            'device_id' => 'DRX-'.uniqid(), 'currency' => 'NGN', 'last_sync_at' => now()->subHour(),
        ], $attributes));
        $store->forceFill(['created_at' => $attributes['created_at'] ?? now()->subDays(60)])->save();

        return $store->fresh();
    }

    private function sale(Store $store, Carbon $at, array $over = []): void
    {
        DB::table('sales')->insert(array_merge([
            'id' => (string) Str::uuid(), 'store_id' => $store->id, 'transaction_number' => 'TXN-'.uniqid(),
            'cashier_id' => $this->owner->id, 'total_amount' => 1000, 'amount_paid' => 1000,
            'payment_method' => 'cash', 'created_at' => $at, 'updated_at' => $at,
        ], $over));
    }

    private function sellsDailyUntil(Store $store, int $lastSaleDaysAgo): void
    {
        for ($daysAgo = 28; $daysAgo >= $lastSaleDaysAgo; $daysAgo--) {
            $this->sale($store, now()->subDays($daysAgo)->setTime(10, 0));
        }
    }

    private function stuckReport(Store $store, Carbon $reportedAt): void
    {
        DeviceQueueReport::create([
            'store_id' => $store->id, 'device_id' => 'DRX-Q1', 'queue_depth' => 9,
            'stuck_count' => 4, 'stuck_items' => [], 'reported_at' => $reportedAt,
        ]);
    }

    private function failure(Store $store, string $reason, Carbon $at, ?string $recordId = null): void
    {
        DB::table('sync_failures')->insert([
            'id' => (string) Str::uuid(), 'store_id' => $store->id, 'table_name' => 'unknown',
            'record_id' => $recordId, 'reason' => $reason, 'created_at' => $at,
        ]);
    }

    private function statusOf(Store $store): array
    {
        return app(StoreOperatingStatus::class)->forStore($store->fresh());
    }

    #[Test]
    public function a_store_selling_every_day_reads_selling_with_its_last_sale(): void
    {
        $store = $this->store();
        $this->sellsDailyUntil($store, 1);

        $status = $this->statusOf($store);

        $this->assertSame(['selling', 'Selling'], [$status['key'], $status['label']]);
        $this->assertSame(now()->subDay()->setTime(10, 0)->toIso8601String(), $status['last_sale_at']);
        $this->assertSame(now()->subHour()->toIso8601String(), $status['contact_at']);
        $this->assertSame(now()->toIso8601String(), $status['computed_at']);
    }

    #[Test]
    public function three_missed_selling_days_read_quiet_and_two_do_not(): void
    {
        $quiet = $this->store();
        $selling = $this->store();
        $this->sellsDailyUntil($quiet, 4);
        $this->sellsDailyUntil($selling, 3);

        $this->assertSame('quiet', $this->statusOf($quiet)['key']);
        $this->assertSame('selling', $this->statusOf($selling)['key']);
    }

    #[Test]
    public function a_fresh_stuck_report_makes_a_quiet_store_failing(): void
    {
        $failing = $this->store();
        $staleStuck = $this->store();
        $this->sellsDailyUntil($failing, 5);
        $this->sellsDailyUntil($staleStuck, 5);
        $this->stuckReport($failing, now()->subHours(24));
        $this->stuckReport($staleStuck, now()->subHours(25));

        $status = $this->statusOf($failing);

        $this->assertSame(['sync_failing', 'Sync failing', 4], [$status['key'], $status['label'], $status['stuck_changes']]);
        $this->assertSame('quiet', $this->statusOf($staleStuck)['key']);
    }

    #[Test]
    public function contact_older_than_a_day_reads_offline_and_exactly_a_day_does_not(): void
    {
        $offline = $this->store(['last_sync_at' => now()->subHours(24)->subSecond()]);
        $onTime = $this->store(['last_sync_at' => now()->subHours(24)]);
        $this->stuckReport($offline, now()->subMinutes(5));
        $this->sellsDailyUntil($offline, 1);
        $this->sellsDailyUntil($onTime, 1);

        $this->assertSame('offline', $this->statusOf($offline)['key']);
        $this->assertSame('selling', $this->statusOf($onTime)['key']);
    }

    #[Test]
    public function a_store_registered_today_is_setting_up_and_an_older_unsynced_one_is_offline(): void
    {
        $today = $this->store(['last_sync_at' => null, 'created_at' => now()->subHours(2)]);
        $older = $this->store(['last_sync_at' => null, 'created_at' => now()->subDays(3)]);

        $this->assertSame(['setting_up', 'Setting up', null], [$this->statusOf($today)['key'], $this->statusOf($today)['label'], $this->statusOf($today)['contact_at']]);
        $this->assertSame('offline', $this->statusOf($older)['key']);
    }

    #[Test]
    public function setting_up_lasts_fourteen_days_without_a_sale(): void
    {
        $boundary = $this->store(['created_at' => now()->subDays(14)]);
        $past = $this->store(['created_at' => now()->subDays(14)->subMinute()]);

        $this->assertSame('setting_up', $this->statusOf($boundary)['key']);
        $this->assertSame('quiet', $this->statusOf($past)['key']);
    }

    #[Test]
    public function a_voided_sale_is_not_a_sale_and_a_legacy_unscoped_one_is(): void
    {
        $voided = $this->store(['created_at' => now()->subDays(5)]);
        $this->sale($voided, now()->subDay(), ['deleted_at' => now()]);

        $this->owner = User::create([
            'first_name' => 'Legacy', 'last_name' => 'Owner', 'email' => 'legacy-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
        $legacy = $this->store(['created_at' => now()->subDays(5)]);
        $this->sale($legacy, now()->subDay(), ['store_id' => null]);

        $this->assertSame(['setting_up', null], [$this->statusOf($voided)['key'], $this->statusOf($voided)['last_sale_at']]);
        $this->assertSame('selling', $this->statusOf($legacy)['key']);
    }

    #[Test]
    public function a_sale_from_a_device_clock_in_the_future_does_not_hide_a_quiet_store(): void
    {
        $store = $this->store();
        $this->sellsDailyUntil($store, 5);
        $this->sale($store, now()->addDays(30));

        $status = $this->statusOf($store);

        $this->assertSame('quiet', $status['key']);
        $this->assertSame(now()->subDays(5)->setTime(10, 0)->toIso8601String(), $status['last_sale_at']);
    }

    #[Test]
    public function an_owners_unscoped_legacy_sales_belong_only_to_their_oldest_store(): void
    {
        $oldest = $this->store(['created_at' => now()->subDays(400)]);
        $this->sellsDailyUntil($oldest, 1);
        DB::table('sales')->where('store_id', $oldest->id)->update(['store_id' => null]);
        $newBranch = $this->store(['last_sync_at' => null, 'created_at' => now()->subHours(2)]);

        $branch = $this->statusOf($newBranch);

        $this->assertSame(['setting_up', null], [$branch['key'], $branch['last_sale_at']]);
        $this->assertSame('selling', $this->statusOf($oldest)['key']);

        $cashier = User::create([
            'first_name' => 'Staff', 'last_name' => 'Branch', 'email' => 'staff-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'cashier', 'store_id' => $newBranch->id,
        ]);
        $this->sale($newBranch, now()->subHour(), ['store_id' => null, 'cashier_id' => $cashier->id]);

        $branch = $this->statusOf($newBranch);

        $this->assertSame(['setting_up', now()->subHour()->toIso8601String()], [$branch['key'], $branch['last_sale_at']]);
    }

    #[Test]
    public function a_row_failure_that_lost_its_record_id_is_not_a_whole_push_rejection(): void
    {
        $store = $this->store();
        $this->sellsDailyUntil($store, 1);
        DB::table('sync_failures')->insert([
            'id' => (string) Str::uuid(), 'store_id' => $store->id, 'table_name' => 'sales',
            'record_id' => null, 'reason' => 'server_error', 'created_at' => now()->subMinutes(30),
        ]);

        $this->assertSame('selling', $this->statusOf($store)['key']);
    }

    public static function rejections(): array
    {
        return [
            'server error after the last push' => ['server_error', 30, null, 'sync_failing'],
            'store limit after the last push' => ['store_limit_exceeded', 30, null, 'sync_failing'],
            'server error before the last push' => ['server_error', 90, null, 'selling'],
            'plan switched off' => ['sync_disabled', 30, null, 'selling'],
            'deferred push' => ['sync_throttled', 30, null, 'selling'],
            'one row refused, the push went through' => ['server_error', 30, 'sale-1', 'selling'],
        ];
    }

    #[Test]
    #[DataProvider('rejections')]
    public function only_whole_push_failures_since_the_last_accepted_push_are_failing(string $reason, int $minutesAgo, ?string $recordId, string $key): void
    {
        $store = $this->store();
        $this->sellsDailyUntil($store, 1);
        $this->failure($store, $reason, now()->subMinutes($minutesAgo), $recordId);

        $this->assertSame($key, $this->statusOf($store)['key']);
    }

    #[Test]
    public function a_refused_push_counts_within_a_day_while_pulls_keep_the_store_in_contact(): void
    {
        $recent = $this->store(['last_sync_at' => now()->subDays(3)]);
        $old = $this->store(['last_sync_at' => now()->subDays(3)]);

        foreach ([$recent, $old] as $index => $store) {
            $this->sellsDailyUntil($store, 1);
            UserDevice::create([
                'user_id' => $this->owner->id, 'store_id' => $store->id,
                'device_id' => 'DRX-PULL-'.$index, 'last_synced_at' => now()->subMinutes(10),
            ]);
        }

        $this->failure($recent, 'server_error', now()->subHours(23));
        $this->failure($old, 'server_error', now()->subHours(25));

        $this->assertSame('sync_failing', $this->statusOf($recent)['key']);
        $this->assertSame('selling', $this->statusOf($old)['key']);
    }

    #[Test]
    public function a_naira_store_left_on_utc_buckets_its_days_in_lagos(): void
    {
        $naira = $this->store(['timezone' => 'UTC', 'currency' => 'NGN']);
        $unknown = $this->store(['timezone' => 'UTC', 'currency' => 'USD']);

        foreach ([$naira, $unknown] as $store) {
            $this->sellsDailyUntil($store, 5);
            $this->sale($store, Carbon::parse('2026-12-21 00:15', 'Africa/Lagos')->utc());
        }

        $this->assertSame('UTC', $naira->timezone);
        $this->assertSame('selling', $this->statusOf($naira)['key']);
        $this->assertSame('quiet', $this->statusOf($unknown)['key']);
    }
}
