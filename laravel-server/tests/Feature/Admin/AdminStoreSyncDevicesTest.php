<?php

namespace Tests\Feature\Admin;

use App\Models\DeviceQueueReport;
use App\Models\DeviceStockReport;
use App\Models\DeviceTableReport;
use App\Models\Store;
use App\Models\User;
use App\Models\UserDevice;
use App\Services\Admin\AdminRoleService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreSyncDevicesTest extends TestCase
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
        $this->store = $this->makeStore();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function user(string $role, string $first = 'A', string $last = 'B'): User
    {
        return User::create([
            'first_name' => $first, 'last_name' => $last, 'email' => $role.'-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role,
        ]);
    }

    private function makeStore(): Store
    {
        return Store::create([
            'user_id' => $this->owner->id, 'name' => 'Sync Store '.uniqid(), 'device_id' => 'DRX-MAIN-'.uniqid(),
            'currency' => 'NGN', 'last_sync_at' => now()->subMinute(),
        ]);
    }

    private function queue(string $deviceId, int $depth, int $stuck, Carbon $at, ?string $userId = null, ?Store $store = null): void
    {
        DeviceQueueReport::create([
            'store_id' => ($store ?? $this->store)->id, 'device_id' => $deviceId, 'user_id' => $userId,
            'queue_depth' => $depth, 'stuck_count' => $stuck,
            'stuck_items' => array_map(fn (int $i) => ['table_name' => 'products', 'record_id' => "p{$i}", 'attempts' => 6, 'reason' => 'server_error'], $stuck > 0 ? range(1, min($stuck, 50)) : []),
            'reported_at' => $at,
        ]);
    }

    private function stock(string $deviceId, float $deviceQty, float $deviceValue, Carbon $at, ?string $userId = null): void
    {
        DeviceStockReport::create([
            'store_id' => $this->store->id, 'device_id' => $deviceId, 'user_id' => $userId,
            'device_batch_count' => 4, 'device_quantity_sum' => $deviceQty, 'device_value_sum' => $deviceValue,
            'server_batch_count' => 4, 'server_quantity_sum' => 100, 'server_value_sum' => 10000,
            'reported_at' => $at,
        ]);
    }

    private function tables(string $deviceId, Carbon $at, int $deviceSales = 10, ?string $userId = null): void
    {
        DeviceTableReport::create([
            'store_id' => $this->store->id, 'device_id' => $deviceId, 'user_id' => $userId, 'diverged_count' => 0,
            'tables' => [
                ['table' => 'sales', 'device_rows' => $deviceSales, 'device_version_sum' => $deviceSales, 'server_rows' => 10, 'server_version_sum' => 10, 'row_delta' => $deviceSales - 10, 'version_delta' => $deviceSales - 10, 'verdict' => $deviceSales === 10 ? 'agrees' : 'behind'],
                ['table' => 'sale_items', 'device_rows' => 30, 'device_version_sum' => 30, 'server_rows' => 30, 'server_version_sum' => 30, 'row_delta' => 0, 'version_delta' => 0, 'verdict' => 'agrees'],
                ['table' => 'stock_movements', 'device_rows' => 40, 'device_version_sum' => 40, 'server_rows' => 40, 'server_version_sum' => 40, 'row_delta' => 0, 'version_delta' => 0, 'verdict' => 'agrees'],
                ['table' => 'customers', 'device_rows' => 5, 'device_version_sum' => 5, 'server_rows' => 5, 'server_version_sum' => 5, 'row_delta' => 0, 'version_delta' => 0, 'verdict' => 'agrees'],
            ],
            'reported_at' => $at,
        ]);
    }

    private function devices(?User $admin = null)
    {
        return $this->actingAs($admin ?? $this->superAdmin)
            ->getJson('/api/v1/admin/stores/'.$this->store->id.'/sync-devices')
            ->assertOk();
    }

    private function row($response, string $deviceId, string $group = 'devices'): array
    {
        return collect($response->json($group))->firstWhere('device_id', $deviceId);
    }

    private function adminWith(array $permissions): User
    {
        $role = app(AdminRoleService::class)->createRole('Viewer '.uniqid(), $permissions, $this->superAdmin->id);

        return $this->user(is_array($role) ? ($role['slug'] ?? '') : $role->slug);
    }

    #[Test]
    public function one_row_per_device_joins_its_three_reports(): void
    {
        UserDevice::create(['user_id' => $this->owner->id, 'store_id' => $this->store->id, 'device_id' => 'DRX-A', 'device_label' => 'Edge on Windows', 'app_version' => '0.0.43', 'build_sha' => 'abc123']);
        $this->queue('DRX-A', 2, 0, now()->subMinutes(4));
        $this->stock('DRX-A', 100, 10000, now()->subMinutes(10));
        $this->tables('DRX-A', now()->subMinutes(20));
        $this->stock('DRX-B', 100, 10000, now()->subMinutes(5));

        $response = $this->devices();
        $a = $this->row($response, 'DRX-A');

        $this->assertCount(2, $response->json('devices'));
        $this->assertSame(['Edge on Windows', '0.0.43', 'abc123', now()->subMinutes(4)->toIso8601String()], [$a['device_label'], $a['app_version'], $a['build_sha'], $a['last_report_at']]);
        $this->assertSame([2, 0, false], [$a['waiting']['queue_depth'], $a['waiting']['stuck_count'], $a['waiting']['truncated']]);
        $this->assertSame(['agrees', 'agrees'], [$a['records']['verdict'], $a['stock']['verdict']]);
        $this->assertSame(['sales', 'sale_items', 'stock_movements'], array_column($a['records']['tables'], 'table'));
        $this->assertNull($this->row($response, 'DRX-B')['waiting']);
        $this->assertSame(['not_measured', []], [$this->row($response, 'DRX-B')['records']['verdict'], $this->row($response, 'DRX-B')['records']['tables']]);
    }

    #[Test]
    public function a_disagreeing_table_outside_the_three_is_listed_too(): void
    {
        DeviceTableReport::create([
            'store_id' => $this->store->id, 'device_id' => 'DRX-A', 'diverged_count' => 1,
            'tables' => [['table' => 'customers', 'device_rows' => 7, 'device_version_sum' => 7, 'server_rows' => 5, 'server_version_sum' => 5, 'row_delta' => 2, 'version_delta' => 2, 'verdict' => 'diverged']],
            'reported_at' => now()->subMinutes(3),
        ]);

        $records = $this->row($this->devices(), 'DRX-A')['records'];

        $this->assertSame('amber', $records['verdict']);
        $this->assertSame([['table' => 'customers', 'device_rows' => 7, 'server_rows' => 5, 'row_delta' => 2, 'verdict' => 'diverged']], $records['tables']);
    }

    #[Test]
    public function a_stuck_device_reads_after_it_sends_in_both_columns_and_sorts_first(): void
    {
        $this->stock('DRX-OK', 100, 10000, now()->subMinute());
        $this->queue('DRX-STUCK', 214, 50, now()->subMinutes(30));
        $this->stock('DRX-STUCK', 90, 9000, now()->subMinutes(30));
        $this->tables('DRX-STUCK', now()->subMinutes(30), 9);

        $response = $this->devices();
        $stuck = $this->row($response, 'DRX-STUCK');

        $this->assertSame('DRX-STUCK', $response->json('devices.0.device_id'));
        $this->assertSame(['after_it_sends', 'after_it_sends'], [$stuck['records']['verdict'], $stuck['stock']['verdict']]);
        $this->assertSame([214, 50], [$stuck['waiting']['queue_depth'], $stuck['waiting']['stuck_count']]);
    }

    #[Test]
    public function three_more_units_at_the_same_value_is_amber_and_a_value_past_one_percent_is_red(): void
    {
        $this->stock('DRX-AMBER', 103, 10000, now()->subMinutes(2));
        $this->stock('DRX-RED', 103, 10200, now()->subMinutes(2));
        $this->stock('DRX-EDGE', 103, 10100, now()->subMinutes(2));

        $response = $this->devices();

        $this->assertEquals(['amber', 3], [$this->row($response, 'DRX-AMBER')['stock']['verdict'], $this->row($response, 'DRX-AMBER')['stock']['quantity_delta']]);
        $this->assertSame('red', $this->row($response, 'DRX-RED')['stock']['verdict']);
        $this->assertSame('amber', $this->row($response, 'DRX-EDGE')['stock']['verdict']);
        $this->assertSame(['DRX-RED', 'stock_differs_red'], [$response->json('devices.0.device_id'), $response->json('summary.level')]);
    }

    #[Test]
    public function a_fifteen_day_old_device_is_stopped_and_left_out_of_the_badge_while_a_three_day_old_one_stays_live(): void
    {
        $this->queue('DRX-GONE', 1, 3, now()->subDays(15));
        $this->stock('DRX-OLD', 120, 10000, now()->subDays(3));
        $this->stock('DRX-NOW', 100, 10000, now()->subMinute());

        $response = $this->devices();

        $this->assertSame(['DRX-NOW', 'DRX-OLD'], array_column($response->json('devices'), 'device_id'));
        $this->assertSame(['DRX-GONE'], array_column($response->json('stopped'), 'device_id'));
        $this->assertSame(1, $this->row($response, 'DRX-GONE', 'stopped')['waiting']['queue_depth']);
        $this->assertSame('not_comparable', $this->row($response, 'DRX-OLD')['stock']['verdict']);
        $this->assertSame([null, 0, 1], [$response->json('summary.badge'), $response->json('summary.counts.stuck_changes'), $response->json('summary.counts.stopped_devices')]);
    }

    #[Test]
    public function stock_at_cost_is_sent_to_super_admins_only(): void
    {
        $this->stock('DRX-A', 103, 10000, now()->subMinutes(2));
        $platformAdmin = $this->user('platform_admin');

        $super = $this->row($this->devices(), 'DRX-A')['stock'];
        $other = $this->row($this->devices($platformAdmin), 'DRX-A')['stock'];

        $this->assertEquals([10000, 10000, 0], [$super['device_value_sum'], $super['server_value_sum'], $super['value_delta']]);
        foreach (['device_value_sum', 'server_value_sum', 'value_delta'] as $key) {
            $this->assertArrayNotHasKey($key, $other);
        }
        $this->assertEquals(['amber', 3, 0], [$other['verdict'], $other['quantity_delta'], $other['batch_delta']]);
    }

    #[Test]
    public function the_summary_is_the_same_sync_state_the_store_detail_returns(): void
    {
        $this->queue('DRX-A', 30, 12, now()->subMinutes(5));
        $this->stock('DRX-B', 103, 10000, now()->subMinutes(5));
        $this->queue('DRX-C', 4, 2, now()->subDays(20));

        $detail = $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/'.$this->store->id)->assertOk();

        $this->assertSame($detail->json('operational_metrics.sync_state'), $this->devices()->json('summary'));
        $this->assertSame('12 stuck', $this->devices()->json('summary.badge'));
    }

    #[Test]
    public function the_user_name_comes_from_the_newest_report(): void
    {
        $chinedu = $this->user('sales_staff', 'Chinedu', 'Eze');
        $ada = $this->user('sales_staff', 'Ada', 'Obi');
        $this->queue('DRX-A', 0, 0, now()->subHours(3), $ada->id);
        $this->stock('DRX-A', 100, 10000, now()->subMinutes(2), $chinedu->id);
        $this->tables('DRX-A', now()->subHour(), 10, $ada->id);
        $this->stock('DRX-B', 100, 10000, now()->subMinutes(2));

        $response = $this->devices();

        $this->assertSame('Chinedu Eze', $this->row($response, 'DRX-A')['user_name']);
        $this->assertNull($this->row($response, 'DRX-B')['user_name']);
    }

    #[Test]
    public function at_most_fifty_live_devices_are_returned_and_another_stores_reports_never_appear(): void
    {
        foreach (range(1, 55) as $i) {
            $this->queue("DRX-{$i}", 0, 0, now()->subMinutes($i));
        }
        $this->queue('DRX-ELSEWHERE', 9, 9, now(), null, $this->makeStore());

        $response = $this->devices();

        $this->assertCount(50, $response->json('devices'));
        $this->assertSame('DRX-1', $response->json('devices.0.device_id'));
        $this->assertNotContains('DRX-ELSEWHERE', array_column($response->json('devices'), 'device_id'));
        $this->assertSame(0, $response->json('summary.counts.stuck_changes'));
    }

    #[Test]
    public function a_caller_without_view_platform_health_is_refused(): void
    {
        $this->actingAs($this->adminWith(['view_platform_data']))
            ->getJson('/api/v1/admin/stores/'.$this->store->id.'/sync-devices')
            ->assertForbidden();
        $this->actingAs($this->adminWith(['view_platform_data', 'view_platform_health']))
            ->getJson('/api/v1/admin/stores/'.$this->store->id.'/sync-devices')
            ->assertOk();
    }

    #[Test]
    public function an_unknown_store_is_not_found(): void
    {
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores/missing-store/sync-devices')->assertNotFound();
    }

    #[Test]
    public function the_query_count_does_not_grow_with_the_number_of_devices(): void
    {
        $count = function (): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->devices();
            DB::disableQueryLog();

            return count(DB::getQueryLog());
        };

        foreach (range(1, 2) as $i) {
            $this->queue("DRX-{$i}", 1, 1, now()->subMinutes($i), $this->owner->id);
            $this->stock("DRX-{$i}", 100, 10000, now()->subMinutes($i));
            $this->tables("DRX-{$i}", now()->subMinutes($i));
        }
        $few = $count();

        foreach (range(3, 20) as $i) {
            $this->queue("DRX-{$i}", 1, 1, now()->subMinutes($i), $this->owner->id);
            $this->stock("DRX-{$i}", 100, 10000, now()->subMinutes($i));
            $this->tables("DRX-{$i}", now()->subMinutes($i));
        }

        $this->assertSame($few, $count());
    }
}
