<?php

namespace Tests\Feature\Admin;

use App\Models\DeviceQueueReport;
use App\Models\Store;
use App\Models\SyncFailure;
use App\Models\User;
use App\Models\UserDevice;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminSyncRefusalReasonsTest extends TestCase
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
            'user_id' => $this->owner->id, 'name' => 'Refusal Store '.uniqid(), 'device_id' => 'DRX-'.uniqid(),
            'currency' => 'NGN', 'last_sync_at' => now()->subMinute(),
        ]);
    }

    private function failure(string $reason, string $table, Carbon $at, ?string $deviceId = null, ?string $recordId = null, ?Store $store = null, string $operation = 'INSERT'): void
    {
        SyncFailure::create([
            'store_id' => ($store ?? $this->store)->id, 'table_name' => $table, 'record_id' => $recordId ?? 'rec-'.uniqid(),
            'operation' => $operation, 'reason' => $reason, 'device_id' => $deviceId, 'app_version' => $deviceId ? '0.0.43' : null,
            'created_at' => $at,
        ]);
    }

    private function health(string $query = '')
    {
        return $this->actingAs($this->superAdmin)
            ->getJson("/api/v1/admin/sync/stores/{$this->store->id}{$query}")
            ->assertOk();
    }

    #[Test]
    public function reasons_are_grouped_and_counted_within_the_last_seven_days(): void
    {
        UserDevice::create(['user_id' => $this->owner->id, 'store_id' => $this->store->id, 'device_id' => 'DRX-TILL', 'device_label' => 'Edge on Windows']);
        foreach (range(1, 3) as $i) {
            $this->failure('server_error', 'products', now()->subHours($i), 'DRX-TILL');
        }
        $this->failure('server_error', 'stock_batches', now()->subDays(6)->startOfDay());
        $this->failure('server_error', 'customers', now()->subDays(2), 'DRX-OTHER');
        $this->failure('server_error', 'sales', now()->subDays(7)->subMinute());
        $this->failure('version_conflict', 'sales', now()->subMinutes(30), 'DRX-TILL');

        $reasons = collect($this->health()->json('reasons'))->keyBy('reason');

        $this->assertSame(['server_error', 'version_conflict'], $reasons->keys()->all());
        $this->assertSame(
            [5, ['products', 'customers', 'stock_batches'], now()->subHour()->toIso8601String(), 'DRX-TILL', 'Edge on Windows'],
            [$reasons['server_error']['count'], $reasons['server_error']['tables'], $reasons['server_error']['last_at'], $reasons['server_error']['device_id'], $reasons['server_error']['device_label']],
        );
        $this->assertSame(1, $reasons['version_conflict']['count']);
    }

    #[Test]
    public function accepted_cross_store_references_and_deferred_throttles_are_left_out(): void
    {
        $this->failure('cross_store_reference', 'products', now()->subHour());
        $this->failure('sync_throttled', 'unknown', now()->subHour());
        $this->failure('forbidden', 'products', now()->subHour());

        $this->assertSame(['forbidden'], array_column($this->health()->json('reasons'), 'reason'));
    }

    #[Test]
    public function another_stores_refusals_never_count(): void
    {
        $this->failure('forbidden', 'products', now()->subHour(), null, null, $this->makeStore());

        $this->assertSame([], $this->health()->json('reasons'));
    }

    #[Test]
    public function the_reason_filter_narrows_the_list_and_still_pages_at_fifty(): void
    {
        foreach (range(1, 55) as $i) {
            $this->failure('forbidden', 'products', now()->subMinutes($i), 'DRX-TILL');
        }
        $this->failure('server_error', 'sales', now());

        $first = $this->health('?reason=forbidden');
        $second = $this->health('?reason=forbidden&page=2');

        $this->assertSame([50, 55, 2], [count($first->json('failures.data')), $first->json('failures.meta.total'), $first->json('failures.meta.last_page')]);
        $this->assertSame(['forbidden'], array_values(array_unique(array_column($second->json('failures.data'), 'reason'))));
        $this->assertCount(5, $second->json('failures.data'));
        $this->assertSame(['DRX-TILL', '0.0.43'], [$first->json('failures.data.0.device_id'), $first->json('failures.data.0.app_version')]);
    }

    #[Test]
    public function an_unknown_reason_is_ignored(): void
    {
        $this->failure('forbidden', 'products', now());
        $this->failure('server_error', 'sales', now());

        $this->assertSame(2, $this->health('?reason=DROP%20TABLE')->json('failures.meta.total'));
    }

    #[Test]
    public function a_stuck_item_carries_its_earliest_refusal_in_this_store_and_its_operation(): void
    {
        DeviceQueueReport::create([
            'store_id' => $this->store->id, 'device_id' => 'DRX-TILL', 'queue_depth' => 5, 'stuck_count' => 2,
            'stuck_items' => [
                ['table_name' => 'products', 'record_id' => 'p1', 'attempts' => 47, 'reason' => 'server_error'],
                ['table_name' => 'products', 'record_id' => 'never-refused', 'attempts' => 6, 'reason' => 'server_error'],
            ],
            'reported_at' => now()->subMinutes(2),
        ]);
        $this->failure('server_error', 'products', now()->subHours(3), 'DRX-TILL', 'p1');
        $this->failure('server_error', 'products', now()->subHours(1), 'DRX-TILL', 'p1');
        $this->failure('server_error', 'sales', now()->subDays(2), 'DRX-TILL', 'p1');
        $this->failure('server_error', 'products', now()->subDays(5), 'DRX-TILL', 'p1', $this->makeStore());
        $this->failure('server_error', 'products', now()->subHours(2), 'DRX-TILL', 'p1', null, 'UPDATE');

        $items = $this->actingAs($this->superAdmin)
            ->getJson("/api/v1/admin/stores/{$this->store->id}/sync-devices")
            ->assertOk()
            ->json('devices.0.waiting.stuck_items');

        $this->assertSame([now()->subHours(3)->toIso8601String(), 'INSERT', 47], [$items[0]['first_refused_at'], $items[0]['operation'], $items[0]['attempts']]);
        $this->assertNull($items[1]['first_refused_at']);
        $this->assertNull($items[1]['operation']);
    }
}
