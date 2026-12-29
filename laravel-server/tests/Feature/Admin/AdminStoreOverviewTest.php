<?php

namespace Tests\Feature\Admin;

use App\Models\Store;
use App\Models\User;
use App\Services\Admin\AdminRoleService;
use App\Services\Admin\StoreOverview\StoreSalesOverview;
use App\Services\Admin\StoreStatus\StoreStatusSnapshotWriter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreOverviewTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-24 12:00:00', 'UTC'));
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);

        $this->superAdmin = $this->user('super_admin');
        $this->owner = $this->user('store_owner');
        $this->store = $this->makeStore('Africa/Lagos', now()->subDays(200));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    #[Test]
    public function a_lagos_sale_at_23_30_utc_counts_as_the_next_local_day(): void
    {
        $this->sale('2026-12-23 23:30:00', 500);
        $this->sale('2026-12-23 22:30:00', 700);

        $overview = $this->overview($this->superAdmin);

        $this->assertSame('Africa/Lagos', $overview['timezone']);
        $this->assertSame(['count' => 1, 'amount' => 500], $overview['today']);
        $this->assertSame(['date' => '2026-12-24', 'count' => 1], $overview['daily'][29]);
        $this->assertSame(['date' => '2026-12-23', 'count' => 1], $overview['daily'][28]);
    }

    #[Test]
    public function a_utc_zoned_naira_store_counts_its_days_in_lagos_time(): void
    {
        $this->store->update(['timezone' => 'UTC']);
        $this->sale('2026-12-23 23:30:00', 500);

        $overview = $this->overview($this->superAdmin);

        $this->assertSame('Africa/Lagos', $overview['timezone']);
        $this->assertSame(1, $overview['today']['count']);
        $this->assertSame(['date' => '2026-12-24', 'count' => 1], $overview['daily'][29]);
    }

    #[Test]
    public function voided_sales_are_left_out_of_every_figure(): void
    {
        $this->sale('2026-12-24 09:00:00', 400);
        $this->sale('2026-12-24 10:00:00', 9000, ['deleted_at' => now()]);

        $overview = $this->overview($this->superAdmin);

        $this->assertSame(['count' => 1, 'amount' => 400], $overview['today']);
        $this->assertSame(['count' => 1, 'amount' => 400, 'average' => 400], $overview['last_30']);
        $this->assertSame(1, $overview['all_time']['count']);
        $this->assertSame(400, $overview['all_time']['amount']);
        $this->assertSame(1, collect($overview['daily'])->sum('count'));
    }

    #[Test]
    public function days_and_months_are_zero_filled_and_end_with_the_current_one(): void
    {
        $this->sale('2026-12-24 08:00:00', 100);
        $this->sale('2026-12-10 08:00:00', 100);
        $this->sale('2026-12-10 09:00:00', 100);
        $this->sale('2026-11-25 08:00:00', 100);
        $this->sale('2026-09-15 08:00:00', 100);
        $this->sale('2026-06-30 08:00:00', 100);

        $overview = $this->overview($this->superAdmin);

        $this->assertCount(30, $overview['daily']);
        $this->assertSame(['date' => '2026-11-25', 'count' => 1], $overview['daily'][0]);
        $this->assertSame(['date' => '2026-12-10', 'count' => 2], $overview['daily'][15]);
        $this->assertSame(['date' => '2026-12-11', 'count' => 0], $overview['daily'][16]);
        $this->assertSame(['date' => '2026-12-24', 'count' => 1], $overview['daily'][29]);
        $this->assertSame([
            ['month' => '2026-07', 'count' => 0],
            ['month' => '2026-08', 'count' => 0],
            ['month' => '2026-09', 'count' => 1],
            ['month' => '2026-10', 'count' => 0],
            ['month' => '2026-11', 'count' => 1],
            ['month' => '2026-12', 'count' => 3],
        ], $overview['monthly']);
        $this->assertSame(Carbon::parse('2026-06-30 08:00:00', 'UTC')->toIso8601String(), $overview['all_time']['first_sale_at']);
    }

    #[Test]
    public function the_30_day_count_matches_the_fleet_list_snapshot(): void
    {
        $this->sale(now()->subDays(31)->toDateTimeString(), 100);
        $this->sale(now()->subDays(30)->addMinute()->toDateTimeString(), 100);
        $this->sale(now()->subDays(2)->toDateTimeString(), 100);
        $this->sale(now()->addHour()->toDateTimeString(), 100);

        $overview = $this->overview($this->superAdmin);
        $snapshot = app(StoreStatusSnapshotWriter::class)->snapshotValues($this->store->fresh());

        $this->assertSame(2, $overview['last_30']['count']);
        $this->assertSame($snapshot['sales_30d_count'], $overview['last_30']['count']);
    }

    #[Test]
    public function legacy_sales_without_a_store_count_only_for_the_owners_oldest_store(): void
    {
        $newer = $this->makeStore('Africa/Lagos', now()->subDays(10));
        $this->sale('2026-12-24 08:00:00', 100, ['store_id' => null]);

        $this->assertSame(1, $this->overview($this->superAdmin)['all_time']['count']);
        $this->assertSame(0, $this->overview($this->superAdmin, $newer)['all_time']['count']);
    }

    #[Test]
    public function a_platform_data_viewer_sees_counts_but_no_money(): void
    {
        $this->sale('2026-12-24 08:00:00', 100);
        $viewer = $this->adminWith(['view_platform_data']);

        $overview = $this->overview($viewer);

        $this->assertSame(['count' => 1], $overview['today']);
        $this->assertSame(['count' => 1], $overview['last_30']);
        $this->assertSame(['count', 'first_sale_at'], array_keys($overview['all_time']));
        $this->assertArrayNotHasKey('stock_at_cost', $overview);
        $this->assertArrayHasKey('stock_at_cost', $this->overview($this->superAdmin));
    }

    #[Test]
    public function the_change_compares_with_the_30_days_before_and_is_null_without_them(): void
    {
        $this->sale(now()->subDays(1)->toDateTimeString(), 100);
        $this->assertNull($this->overview($this->superAdmin)['count_change_pct']);

        foreach ([35, 40, 45, 50] as $daysAgo) {
            $this->sale(now()->subDays($daysAgo)->toDateTimeString(), 100);
        }
        $this->sale(now()->subDays(3)->toDateTimeString(), 100);
        $this->sale(now()->subDays(4)->toDateTimeString(), 100);

        $this->assertSame(-25, $this->overview($this->superAdmin)['count_change_pct']);
    }

    #[Test]
    public function an_empty_store_reports_zeroes_and_no_first_sale(): void
    {
        $overview = $this->overview($this->superAdmin);

        $this->assertSame(['count' => 0, 'amount' => 0, 'average' => null], $overview['last_30']);
        $this->assertNull($overview['all_time']['first_sale_at']);
        $this->assertSame(0, collect($overview['daily'])->sum('count'));
        $this->assertNull($overview['as_of']);
    }

    #[Test]
    public function adjustments_count_only_adjustment_movements(): void
    {
        $productId = (string) Str::uuid();
        DB::table('products')->insert(['id' => $productId, 'user_id' => $this->owner->id, 'store_id' => $this->store->id, 'name' => 'Paracetamol', 'created_at' => now(), 'updated_at' => now()]);
        foreach ([['adjustment', 2], ['adjustment', 40], ['sale', 1], ['purchase', 1]] as [$type, $daysAgo]) {
            DB::table('stock_movements')->insert([
                'id' => (string) Str::uuid(), 'product_id' => $productId, 'store_id' => $this->store->id, 'movement_type' => $type,
                'quantity' => 1, 'performed_by' => $this->owner->id, 'created_at' => now()->subDays($daysAgo), 'updated_at' => now(),
            ]);
        }

        $activity = $this->detail($this->superAdmin)->json('operational_metrics.stock_activity');

        $this->assertSame([4, 2, 1], [$activity['movements'], $activity['adjustments'], $activity['adjustments_last_window']]);
    }

    #[Test]
    public function the_overview_costs_a_fixed_handful_of_queries_however_many_days_had_sales(): void
    {
        foreach (range(0, 29) as $daysAgo) {
            $this->sale(now()->subDays($daysAgo)->toDateTimeString(), 100);
        }

        DB::flushQueryLog();
        DB::enableQueryLog();
        $overview = app(StoreSalesOverview::class)->forStore($this->store, null, true, 0.0);
        $queries = count(DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertSame(30, collect($overview['daily'])->sum('count'));
        $this->assertLessThanOrEqual(5, $queries);
    }

    #[Test]
    public function the_detail_carries_an_iso_registration_time_beside_the_legacy_string(): void
    {
        $detail = $this->detail($this->superAdmin);

        $this->assertSame(now()->subDays(200)->toIso8601String(), $detail->json('registered_at'));
        $this->assertSame(now()->subDays(200)->format('M d, Y'), $detail->json('created_at'));
    }

    private function overview(User $admin, ?Store $store = null): array
    {
        return $this->detail($admin, $store)->json('overview');
    }

    private function detail(User $admin, ?Store $store = null)
    {
        return $this->actingAs($admin)->getJson('/api/v1/admin/stores/'.($store ?? $this->store)->id)->assertOk();
    }

    private function sale(string $atUtc, float $amount, array $overrides = []): void
    {
        DB::table('sales')->insert([
            'id' => (string) Str::uuid(), 'store_id' => $this->store->id, 'transaction_number' => 'TXN-'.Str::random(8),
            'cashier_id' => $this->owner->id, 'total_amount' => $amount, 'amount_paid' => $amount,
            'payment_method' => 'cash', 'created_at' => $atUtc, 'updated_at' => $atUtc, ...$overrides,
        ]);
    }

    private function makeStore(string $timezone, Carbon $createdAt): Store
    {
        $store = Store::create([
            'user_id' => $this->owner->id, 'name' => 'Store '.Str::random(4), 'device_id' => 'DRX-'.Str::random(6),
            'currency' => 'NGN', 'timezone' => $timezone,
        ]);
        $store->forceFill(['created_at' => $createdAt])->save();

        return $store;
    }

    private function user(string $role): User
    {
        return User::create([
            'first_name' => 'A', 'last_name' => 'B', 'email' => $role.'-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role,
        ]);
    }

    private function adminWith(array $permissions): User
    {
        $role = app(AdminRoleService::class)->createRole('Viewer '.uniqid(), $permissions, $this->superAdmin->id);

        return $this->user($role->slug);
    }
}
