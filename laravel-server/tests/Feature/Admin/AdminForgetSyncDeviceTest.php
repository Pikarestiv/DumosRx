<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\DeviceQueueReport;
use App\Models\DeviceStockReport;
use App\Models\DeviceTableReport;
use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use App\Models\User;
use App\Services\Admin\StoreStatus\StoreStatusSnapshotWriter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminForgetSyncDeviceTest extends TestCase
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

    private function user(string $role): User
    {
        return User::create([
            'first_name' => 'A', 'last_name' => 'B', 'email' => $role.'-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role,
        ]);
    }

    private function makeStore(): Store
    {
        return Store::create([
            'user_id' => $this->owner->id, 'name' => 'Forget Store '.uniqid(), 'device_id' => 'DRX-'.uniqid(),
            'currency' => 'NGN', 'last_sync_at' => now()->subMinute(),
        ]);
    }

    private function reports(Store $store, string $deviceId): void
    {
        DeviceQueueReport::create([
            'store_id' => $store->id, 'device_id' => $deviceId, 'queue_depth' => 7, 'stuck_count' => 3,
            'stuck_items' => [], 'reported_at' => now()->subDays(20),
        ]);
        DeviceStockReport::create([
            'store_id' => $store->id, 'device_id' => $deviceId,
            'device_batch_count' => 1, 'device_quantity_sum' => 1, 'device_value_sum' => 1,
            'server_batch_count' => 1, 'server_quantity_sum' => 1, 'server_value_sum' => 1,
            'reported_at' => now()->subDays(16),
        ]);
        DeviceTableReport::create([
            'store_id' => $store->id, 'device_id' => $deviceId, 'diverged_count' => 0, 'tables' => [],
            'reported_at' => now()->subDays(18),
        ]);
    }

    private function forget(User $admin, string $deviceId, ?Store $store = null)
    {
        return $this->actingAs($admin)->deleteJson('/api/v1/admin/stores/'.($store ?? $this->store)->id.'/sync-devices/'.$deviceId);
    }

    private function reportCount(Store $store, string $deviceId): int
    {
        return collect([DeviceQueueReport::class, DeviceStockReport::class, DeviceTableReport::class])
            ->sum(fn (string $model) => $model::where('store_id', $store->id)->where('device_id', $deviceId)->count());
    }

    #[Test]
    public function forgetting_a_device_removes_its_three_reports_and_logs_what_it_had_waiting(): void
    {
        $this->reports($this->store, 'DRX-GONE');

        $this->forget($this->superAdmin, 'DRX-GONE')
            ->assertOk()
            ->assertExactJson(['deleted' => ['queue' => 1, 'stock' => 1, 'table' => 1]]);

        $this->assertSame(0, $this->reportCount($this->store, 'DRX-GONE'));
        $log = ActivityLog::where('action', 'ADMIN_SYNC_DEVICE_FORGOTTEN')->sole();
        $this->assertSame(
            [$this->store->id, $this->superAdmin->id, ['device_id' => 'DRX-GONE', 'queue_depth_at_last_report' => 7, 'last_report_at' => now()->subDays(16)->toIso8601String()]],
            [$log->store_id, $log->user_id, $log->properties],
        );
        $this->assertFalse(ActivityLog::withoutAdminOnlyActions()->where('store_id', $this->store->id)->exists());
    }

    #[Test]
    public function a_device_with_only_a_stock_report_is_forgotten_with_no_waiting_count(): void
    {
        DeviceStockReport::create([
            'store_id' => $this->store->id, 'device_id' => 'DRX-STOCK',
            'device_batch_count' => 1, 'device_quantity_sum' => 1, 'device_value_sum' => 1,
            'server_batch_count' => 1, 'server_quantity_sum' => 1, 'server_value_sum' => 1,
            'reported_at' => now()->subDays(15),
        ]);

        $this->forget($this->superAdmin, 'DRX-STOCK')->assertOk()->assertExactJson(['deleted' => ['queue' => 0, 'stock' => 1, 'table' => 0]]);

        $this->assertNull(ActivityLog::where('action', 'ADMIN_SYNC_DEVICE_FORGOTTEN')->sole()->properties['queue_depth_at_last_report']);
    }

    #[Test]
    public function a_platform_admin_is_refused_and_nothing_is_removed(): void
    {
        $this->reports($this->store, 'DRX-GONE');

        $this->forget($this->user('platform_admin'), 'DRX-GONE')->assertForbidden();

        $this->assertSame(3, $this->reportCount($this->store, 'DRX-GONE'));
        $this->assertSame(0, ActivityLog::where('action', 'ADMIN_SYNC_DEVICE_FORGOTTEN')->count());
    }

    #[Test]
    public function an_unknown_device_is_not_found_and_logs_nothing(): void
    {
        $this->forget($this->superAdmin, 'DRX-NEVER')->assertNotFound();

        $this->assertSame(0, ActivityLog::where('action', 'ADMIN_SYNC_DEVICE_FORGOTTEN')->count());
    }

    #[Test]
    public function another_stores_reports_for_the_same_device_are_untouched(): void
    {
        $other = $this->makeStore();
        $this->reports($this->store, 'DRX-SHARED');
        $this->reports($other, 'DRX-SHARED');

        $this->forget($this->superAdmin, 'DRX-SHARED')->assertOk();
        $this->forget($this->superAdmin, 'DRX-SHARED', $this->makeStore())->assertNotFound();

        $this->assertSame([0, 3], [$this->reportCount($this->store, 'DRX-SHARED'), $this->reportCount($other, 'DRX-SHARED')]);
    }

    #[Test]
    public function a_device_that_reported_within_the_stopped_threshold_is_refused_and_kept(): void
    {
        $this->reports($this->store, 'DRX-LIVE');
        DeviceStockReport::where('device_id', 'DRX-LIVE')->update(['reported_at' => now()->subDays(13)]);

        $this->forget($this->superAdmin, 'DRX-LIVE')
            ->assertStatus(422)
            ->assertJsonPath('message', 'This device reported in the last 14 days, so it is still in use. Only a device that has stopped reporting can be removed.');

        $this->assertSame(3, $this->reportCount($this->store, 'DRX-LIVE'));
        $this->assertSame(0, ActivityLog::where('action', 'ADMIN_SYNC_DEVICE_FORGOTTEN')->count());
    }

    #[Test]
    public function the_store_status_snapshot_is_refreshed_once_the_device_is_forgotten(): void
    {
        $this->reports($this->store, 'DRX-GONE');
        app(StoreStatusSnapshotWriter::class)->refresh($this->store);
        Carbon::setTestNow(now()->addMinutes(10));

        $this->forget($this->superAdmin, 'DRX-GONE')->assertOk();

        $this->assertSame(now()->toIso8601String(), StoreStatusSnapshot::find($this->store->id)->computed_at->toIso8601String());
    }
}
