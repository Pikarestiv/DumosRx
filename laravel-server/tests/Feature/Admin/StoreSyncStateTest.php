<?php

namespace Tests\Feature\Admin;

use App\Models\DeviceQueueReport;
use App\Models\DeviceStockReport;
use App\Models\DeviceTableReport;
use App\Models\Store;
use App\Models\User;
use App\Models\UserDevice;
use App\Services\Admin\StoreStatus\StoreSyncState;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class StoreSyncStateTest extends TestCase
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
        return Store::create(array_merge([
            'user_id' => $this->owner->id,
            'name' => 'Store '.uniqid(),
            'device_id' => 'DRX-'.uniqid(),
            'currency' => 'NGN',
            'last_sync_at' => now()->subHour(),
        ], $attributes));
    }

    private function stockReport(Store $store, string $deviceId, float $deviceQuantity, Carbon $reportedAt): void
    {
        DeviceStockReport::create([
            'store_id' => $store->id, 'device_id' => $deviceId,
            'device_batch_count' => 2, 'device_quantity_sum' => $deviceQuantity, 'device_value_sum' => 1000,
            'server_batch_count' => 2, 'server_quantity_sum' => 10, 'server_value_sum' => 1000,
            'reported_at' => $reportedAt,
        ]);
    }

    private function state(Store $store): array
    {
        return app(StoreSyncState::class)->forStore($store->fresh());
    }

    #[Test]
    public function one_stores_reports_never_reach_another_store(): void
    {
        $stuckStore = $this->store();
        $quietStore = $this->store();

        DeviceQueueReport::create([
            'store_id' => $stuckStore->id, 'device_id' => 'DRX-A1', 'queue_depth' => 30,
            'stuck_count' => 12, 'stuck_items' => [], 'reported_at' => now()->subMinutes(5),
        ]);
        $this->stockReport($stuckStore, 'DRX-A1', 14, now()->subMinutes(5));
        DeviceTableReport::create([
            'store_id' => $stuckStore->id, 'device_id' => 'DRX-A1', 'diverged_count' => 1,
            'tables' => [['table' => 'sales', 'device_rows' => 5, 'device_version_sum' => 5, 'server_rows' => 3, 'server_version_sum' => 3, 'verdict' => 'diverged']],
            'reported_at' => now()->subMinutes(5),
        ]);

        $stuck = $this->state($stuckStore);
        $quiet = $this->state($quietStore);

        $this->assertSame(['stuck', '12 stuck', 1], [$stuck['level'], $stuck['badge'], $stuck['counts']['devices']]);
        $this->assertSame(['not_measured', null, 0], [$quiet['level'], $quiet['badge'], $quiet['counts']['devices']]);
    }

    #[Test]
    public function contact_through_a_device_alone_counts_as_reaching_us(): void
    {
        $store = $this->store(['last_sync_at' => null]);
        $this->stockReport($store, 'DRX-B1', 10, now()->subHour());
        UserDevice::create([
            'user_id' => $this->owner->id, 'store_id' => $store->id,
            'device_id' => 'DRX-B1', 'last_synced_at' => now()->subHours(3),
        ]);

        $state = $this->state($store);

        $this->assertSame('agrees', $state['level']);
        $this->assertSame(now()->subHours(3)->toIso8601String(), $state['contact_at']);
        $this->assertNull($state['last_sync_at']);
    }

    #[Test]
    public function the_newer_of_the_store_push_and_any_device_contact_wins(): void
    {
        $store = $this->store(['last_sync_at' => now()->subDays(3)]);
        $other = $this->store();
        UserDevice::create([
            'user_id' => $this->owner->id, 'store_id' => $store->id,
            'device_id' => 'DRX-C1', 'last_synced_at' => now()->subDays(2),
        ]);
        UserDevice::create([
            'user_id' => $this->owner->id, 'store_id' => $other->id,
            'device_id' => 'DRX-C2', 'last_synced_at' => now()->subMinute(),
        ]);

        $state = $this->state($store);

        $this->assertSame('offline', $state['level']);
        $this->assertSame(now()->subDays(2)->toIso8601String(), $state['contact_at']);
    }

    #[Test]
    public function a_future_dated_push_is_clamped_to_now(): void
    {
        $store = $this->store(['last_sync_at' => now()->addDays(3)]);

        $state = $this->state($store);

        $this->assertSame(now()->toIso8601String(), $state['contact_at']);
        $this->assertSame(now()->toIso8601String(), $state['last_sync_at']);
    }

    #[Test]
    public function a_disagreeing_report_stops_counting_as_different_after_forty_eight_hours(): void
    {
        $fresh = $this->store();
        $old = $this->store();
        $this->stockReport($fresh, 'DRX-D1', 14, now()->subHours(47));
        $this->stockReport($old, 'DRX-D2', 14, now()->subHours(49));

        $freshState = $this->state($fresh);
        $oldState = $this->state($old);

        $this->assertSame(['differs', '1 differ'], [$freshState['level'], $freshState['badge']]);
        $this->assertSame('stopped_reporting', $oldState['level']);
        $this->assertSame(1, $oldState['counts']['stale_disagreeing']);
        $this->assertSame(0, $oldState['counts']['stopped_devices']);
    }
}
