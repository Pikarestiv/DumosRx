<?php

namespace Tests\Feature\Admin;

use App\Models\DeviceQueueReport;
use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Schema;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreStatusListTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-24 12:00:00', 'UTC'));
        $this->superAdmin = User::create([
            'first_name' => 'Super', 'last_name' => 'Admin', 'email' => 'super@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'super_admin',
        ]);
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function store(string $name, ?array $snapshot, array $attributes = []): Store
    {
        $owner = User::create([
            'first_name' => 'Owner', 'last_name' => $name, 'email' => 'owner-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
        $store = Store::create(array_merge(['user_id' => $owner->id, 'name' => $name, 'device_id' => 'DRX-'.uniqid(), 'currency' => 'NGN'], $attributes));
        StoreStatusSnapshot::whereKey($store->id)->delete();

        if ($snapshot !== null) {
            StoreStatusSnapshot::create(array_merge([
                'store_id' => $store->id, 'operating_status' => 'selling', 'sync_level' => 'agrees',
                'needs_rank' => 4, 'sales_30d_count' => 0, 'computed_at' => now()->subMinutes(3),
            ], $snapshot));
        }

        return $store;
    }

    private function list(array $query = [])
    {
        return $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores?'.http_build_query($query))->assertOk();
    }

    /** @return list<string> */
    private function names(array $query): array
    {
        return array_column($this->list($query)->json('data'), 'name');
    }

    #[Test]
    public function needs_you_puts_every_urgent_store_on_page_one_and_pages_never_repeat_or_skip(): void
    {
        $this->store('No snapshot yet', null);
        $this->store('Rank 4 busy', ['needs_rank' => 4, 'sales_30d_count' => 90]);
        $this->store('Rank 4 slow', ['needs_rank' => 4, 'sales_30d_count' => 2]);
        $this->store('Rank 3 trial', ['needs_rank' => 3, 'operating_status' => 'setting_up']);
        $this->store('Rank 2 quiet', ['needs_rank' => 2, 'operating_status' => 'quiet', 'sales_30d_count' => 1]);
        $this->store('Rank 2 overdue', ['needs_rank' => 2, 'sales_30d_count' => 40]);
        $this->store('Rank 1 failing', ['needs_rank' => 1, 'operating_status' => 'sync_failing', 'sales_30d_count' => 5]);
        $this->store('Rank 1 failing busy', ['needs_rank' => 1, 'operating_status' => 'sync_failing', 'sales_30d_count' => 50]);
        foreach (range(1, 4) as $i) {
            $this->store("Rank 4 tie {$i}", ['needs_rank' => 4, 'sales_30d_count' => 10]);
        }

        $first = $this->names(['sort' => 'needs_you']);
        $second = $this->names(['sort' => 'needs_you', 'page' => 2]);
        $ties = Store::where('name', 'like', 'Rank 4 tie%')->orderBy('id')->pluck('name')->all();

        $this->assertSame(
            ['Rank 1 failing busy', 'Rank 1 failing', 'Rank 2 overdue', 'Rank 2 quiet', 'Rank 3 trial', 'Rank 4 busy', ...$ties],
            $first,
        );
        $this->assertSame(['Rank 4 slow', 'No snapshot yet'], $second);
        $this->assertSame($first, $this->names(['sort' => 'needs_you', 'direction' => 'asc']));
    }

    #[Test]
    public function rows_read_the_cached_status_only_and_show_suspended_in_its_place(): void
    {
        $cached = $this->store('Cached selling', ['computed_at' => now()->subMinutes(4)]);
        DeviceQueueReport::create([
            'store_id' => $cached->id, 'device_id' => 'DRX-Q', 'queue_depth' => 9,
            'stuck_count' => 9, 'stuck_items' => [], 'reported_at' => now(),
        ]);
        $this->store('Suspended quiet', ['operating_status' => 'quiet', 'needs_rank' => 2], ['status' => 'Suspended']);
        $this->store('Never refreshed', null);

        $rows = collect($this->list()->json('data'))->keyBy('name');

        $this->assertSame(
            ['key' => 'selling', 'label' => 'Selling', 'display_label' => 'Selling', 'needs_rank' => 4, 'contact_at' => null, 'last_sale_at' => null, 'stuck_changes' => 0, 'computed_at' => now()->subMinutes(4)->toIso8601String()],
            $rows['Cached selling']['operating_status'],
        );
        $this->assertSame(['quiet', 'Quiet', 'Suspended'], [
            $rows['Suspended quiet']['operating_status']['key'],
            $rows['Suspended quiet']['operating_status']['label'],
            $rows['Suspended quiet']['operating_status']['display_label'],
        ]);
        $this->assertNull($rows['Never refreshed']['operating_status']);
    }

    #[Test]
    public function status_counts_follow_the_filters_but_never_count_test_or_archived_stores(): void
    {
        $this->store('Alpha failing', ['operating_status' => 'sync_failing', 'needs_rank' => 1]);
        $this->store('Alpha quiet', ['operating_status' => 'quiet', 'needs_rank' => 2]);
        $this->store('Alpha selling', []);
        $this->store('Alpha unknown', null);
        $this->store('Alpha demo', ['operating_status' => 'offline', 'needs_rank' => 2], ['is_demo' => true]);
        $this->store('Alpha archived', ['operating_status' => 'offline', 'needs_rank' => 2])->delete();
        $this->store('Beta setting up', ['operating_status' => 'setting_up', 'needs_rank' => 3]);

        $alpha = $this->list(['search' => 'Alpha', 'archived' => 'all'])->json('meta.status_counts');
        $all = $this->list()->json('meta.status_counts');

        $this->assertSame(['sync_failing' => 1, 'offline' => 0, 'setting_up' => 0, 'quiet' => 1, 'selling' => 1, 'unknown' => 1, 'need_you' => 2, 'suspended' => 0], $alpha);
        $this->assertSame(['sync_failing' => 1, 'offline' => 0, 'setting_up' => 1, 'quiet' => 1, 'selling' => 1, 'unknown' => 1, 'need_you' => 3, 'suspended' => 0], $all);
        $this->assertSame(0, array_sum($this->list(['demo' => 'only'])->json('meta.status_counts')));
        $this->assertSame(0, array_sum($this->list(['archived' => 'only'])->json('meta.status_counts')));
    }

    #[Test]
    public function the_list_and_export_still_work_before_the_snapshot_migration_has_run(): void
    {
        $this->store('Beta', null);
        $this->store('Alpha', null);
        Schema::drop('store_status_snapshots');

        $response = $this->list(['sort' => 'needs_you']);
        $ids = Store::orderBy('id')->pluck('name')->all();

        $this->assertSame($ids, array_column($response->json('data'), 'name'));
        $this->assertSame([null, null], array_column($response->json('data'), 'operating_status'));
        $this->assertSame(['sync_failing' => 0, 'offline' => 0, 'setting_up' => 0, 'quiet' => 0, 'selling' => 0, 'unknown' => 2, 'need_you' => 0, 'suspended' => 0], $response->json('meta.status_counts'));
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/export')->assertOk();
    }

    #[Test]
    public function export_rows_carry_the_cached_status(): void
    {
        $this->store('Exported failing', ['operating_status' => 'sync_failing', 'needs_rank' => 1]);

        $rows = $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/export')->assertOk()->json('rows');

        $this->assertSame(['sync_failing', 1], [$rows[0]['operating_status']['key'], $rows[0]['operating_status']['needs_rank']]);
    }
}
