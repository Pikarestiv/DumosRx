<?php

namespace Tests\Feature\Admin;

use App\Models\DeviceQueueReport;
use App\Models\DeviceStockReport;
use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use App\Models\Subscription;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Admin\StoreStatus\StoreStatusSnapshotWriter;
use App\Services\Sync\SyncActivityRecorder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\Test;
use RuntimeException;
use Tests\TestCase;

class StoreStatusRefreshTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-24 12:00:00', 'UTC'));
        SystemConfig::setVal('subscription_plans', [
            'tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]],
        ]);
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);

        $this->owner = $this->user('owner-'.uniqid().'@dumosrx.com', 'store_owner');
        $this->store = Store::create([
            'user_id' => $this->owner->id, 'name' => 'Main Store', 'device_id' => 'WEB-MAIN', 'currency' => 'NGN',
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function user(string $email, string $role): User
    {
        return User::create([
            'first_name' => 'A', 'last_name' => 'B', 'email' => $email,
            'password' => bcrypt('password'), 'role' => $role,
        ]);
    }

    private function push(array $queueState = ['queue_depth' => 0], string $deviceId = 'DRX-TILL-1')
    {
        return $this->actingAs($this->owner)
            ->withHeaders(['X-Device-Id' => $deviceId])
            ->postJson('/api/v1/app/sync/push', ['setup' => true, 'changes' => [], 'queue_state' => $queueState]);
    }

    private function computedAt(?Store $store = null): ?string
    {
        return DB::table('store_status_snapshots')->where('store_id', ($store ?? $this->store)->id)->value('computed_at');
    }

    private function subscription(array $attributes): Subscription
    {
        return Subscription::create(array_merge([
            'user_id' => $this->owner->id, 'plan_name' => 'pro', 'license_key' => 'LIC-'.uniqid(),
            'status' => 'active', 'is_trial' => false, 'start_date' => now()->subDays(40),
        ], $attributes));
    }

    #[Test]
    public function a_new_store_gets_a_setting_up_snapshot_when_it_is_created(): void
    {
        $this->assertSame('setting_up', $this->store->statusSnapshot?->operating_status);

        $admin = $this->user('super-'.uniqid().'@dumosrx.com', 'super_admin');
        $this->actingAs($admin)->postJson('/api/v1/admin/stores', [
            'first_name' => 'New', 'last_name' => 'Owner', 'email' => 'new-owner@dumosrx.com',
            'username' => 'newowner', 'phone' => '08030000000', 'password' => 'Password123!',
            'store_name' => 'Admin Registered Store',
        ])->assertSuccessful();

        $created = Store::where('name', 'Admin Registered Store')->firstOrFail();
        $this->assertSame('setting_up', $created->statusSnapshot?->operating_status);
    }

    #[Test]
    public function a_push_refreshes_the_snapshot_at_most_every_five_minutes(): void
    {
        StoreStatusSnapshot::query()->delete();
        $stuck = ['queue_depth' => 3, 'stuck' => [['table_name' => 'sales', 'record_id' => 's1', 'attempts' => 6, 'reason' => 'forbidden']]];

        $this->push()->assertOk();
        $this->assertSame('2026-12-24 12:00:00', $this->computedAt());
        $this->assertSame('setting_up', StoreStatusSnapshot::find($this->store->id)?->operating_status);

        Carbon::setTestNow(now()->addMinutes(2));
        $this->push($stuck)->assertOk();
        $this->assertSame('2026-12-24 12:00:00', $this->computedAt());

        Carbon::setTestNow(now()->addMinutes(3));
        $this->push($stuck)->assertOk();
        $this->assertSame('2026-12-24 12:05:00', $this->computedAt());
        $this->assertSame([1, 'sync_failing'], [StoreStatusSnapshot::find($this->store->id)?->stuck_changes, StoreStatusSnapshot::find($this->store->id)?->operating_status]);
    }

    #[Test]
    public function a_healthy_till_beside_a_stuck_one_does_not_refresh_on_every_push(): void
    {
        DeviceQueueReport::create([
            'store_id' => $this->store->id, 'device_id' => 'DRX-BROKEN', 'queue_depth' => 2,
            'stuck_count' => 2, 'stuck_items' => [], 'reported_at' => now()->subDays(6),
        ]);
        app(StoreStatusSnapshotWriter::class)->refresh($this->store);
        $this->assertSame(2, StoreStatusSnapshot::find($this->store->id)?->stuck_changes);

        foreach (range(1, 5) as $push) {
            Carbon::setTestNow(now()->addSeconds(30));
            $this->push(['queue_depth' => 0, 'stuck' => []], 'DRX-HEALTHY')->assertOk();
        }

        $this->assertSame('2026-12-24 12:00:00', $this->computedAt());
    }

    #[Test]
    public function a_writer_that_throws_never_changes_the_push_response(): void
    {
        $expected = $this->push()->assertOk()->json();

        $this->app->instance(StoreStatusSnapshotWriter::class, new class extends StoreStatusSnapshotWriter
        {
            public function __construct() {}

            public function refreshIfDue(string $storeId): bool
            {
                throw new RuntimeException('snapshot table is down');
            }
        });
        Carbon::setTestNow(now()->addMinutes(10));

        $this->assertSame($expected, $this->push()->assertOk()->json());
    }

    #[Test]
    public function the_post_push_refresh_runs_only_after_the_response_and_swallows_failures(): void
    {
        StoreStatusSnapshot::query()->delete();

        app(SyncActivityRecorder::class)->refreshStoreStatus($this->store->id);
        $this->assertNull(StoreStatusSnapshot::find($this->store->id));

        $this->app->terminate();
        $this->assertSame('2026-12-24 12:00:00', $this->computedAt());

        StoreStatusSnapshot::query()->delete();
        $this->app->instance(StoreStatusSnapshotWriter::class, new class extends StoreStatusSnapshotWriter
        {
            public function __construct() {}

            public function refreshIfDue(string $storeId): bool
            {
                throw new RuntimeException('snapshot table is down');
            }
        });
        app(SyncActivityRecorder::class)->refreshStoreStatus($this->store->id);
        $this->app->terminate();

        $this->assertNull(StoreStatusSnapshot::find($this->store->id));
    }

    #[Test]
    public function a_push_refused_for_the_store_limit_marks_the_store_failing(): void
    {
        SystemConfig::setVal('subscription_plans', [
            'tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => 1]]],
        ]);
        $branch = Store::create(['user_id' => $this->owner->id, 'name' => 'Branch', 'device_id' => 'WEB-OVER', 'currency' => 'NGN']);
        Carbon::setTestNow(now()->addMinutes(6));
        $branch->forceFill(['last_sync_at' => now()->subHour()])->save();

        $this->actingAs($this->owner)
            ->withHeaders(['X-Device-Id' => 'DRX-OVER', 'X-Store-Id' => $branch->id])
            ->postJson('/api/v1/app/sync/push', ['changes' => []])
            ->assertJsonPath('code', 'STORE_LIMIT_EXCEEDED');

        $this->assertSame([1, 'sync_failing'], [StoreStatusSnapshot::find($branch->id)?->needs_rank, StoreStatusSnapshot::find($branch->id)?->operating_status]);
    }

    #[Test]
    public function a_push_that_died_with_a_server_error_marks_the_store_failing(): void
    {
        Carbon::setTestNow(now()->addMinutes(6));
        $this->store->forceFill(['last_sync_at' => now()->subHour()])->save();
        $request = Request::create('/api/v1/app/sync/push', 'POST', ['changes' => []]);
        $request->setUserResolver(fn () => $this->owner);
        $request->headers->set('X-Store-Id', $this->store->id);

        app(SyncActivityRecorder::class)->recordRejectedPush($request, null);
        $this->assertSame('setting_up', StoreStatusSnapshot::find($this->store->id)?->operating_status);
        $this->app->terminate();

        $this->assertSame('sync_failing', StoreStatusSnapshot::find($this->store->id)?->operating_status);
    }

    #[Test]
    public function clearing_a_devices_stock_report_refreshes_the_snapshot(): void
    {
        DeviceStockReport::create([
            'store_id' => $this->store->id, 'device_id' => 'DRX-OLD', 'device_batch_count' => 3,
            'device_quantity_sum' => 9, 'device_value_sum' => 90, 'server_batch_count' => 2,
            'server_quantity_sum' => 4, 'server_value_sum' => 40, 'reported_at' => now()->subMinute(),
        ]);
        app(StoreStatusSnapshotWriter::class)->refresh($this->store);
        $this->assertSame('stock_differs_red', StoreStatusSnapshot::find($this->store->id)?->sync_level);

        $admin = $this->user('super-'.uniqid().'@dumosrx.com', 'super_admin');
        $this->actingAs($admin)
            ->deleteJson("/api/v1/admin/stores/{$this->store->id}/stock-divergence/DRX-OLD")
            ->assertOk();

        $this->assertSame('offline', StoreStatusSnapshot::find($this->store->id)?->sync_level);
    }

    #[Test]
    public function activating_a_plan_re_ranks_every_store_the_owner_has(): void
    {
        $branch = Store::create(['user_id' => $this->owner->id, 'name' => 'Branch', 'device_id' => 'WEB-BRANCH', 'currency' => 'NGN']);
        $this->subscription(['end_date' => now()->subDays(5)]);
        $this->assertSame([2, 2], [StoreStatusSnapshot::find($this->store->id)?->needs_rank, StoreStatusSnapshot::find($branch->id)?->needs_rank]);

        $admin = $this->user('super-'.uniqid().'@dumosrx.com', 'super_admin');
        $this->actingAs($admin)->postJson("/api/v1/admin/stores/{$this->store->id}/activate-plan", [
            'plan' => 'pro', 'billing_cycle' => 'monthly', 'amount' => 8000, 'reference' => 'GTB-REF-1',
        ])->assertOk();

        $this->assertSame([4, 4], [StoreStatusSnapshot::find($this->store->id)?->needs_rank, StoreStatusSnapshot::find($branch->id)?->needs_rank]);
    }

    #[Test]
    public function the_expiry_command_and_a_deleted_subscription_re_rank_the_owner(): void
    {
        $trial = $this->subscription(['is_trial' => true, 'end_date' => now()->addDays(2)]);
        $this->assertSame(3, StoreStatusSnapshot::find($this->store->id)?->needs_rank);

        Carbon::setTestNow(now()->addDays(3));
        $this->store->forceFill(['last_sync_at' => now()])->save();
        $this->artisan('subscriptions:expire')->assertSuccessful();
        $this->assertSame('expired', $trial->fresh()->status);
        $this->assertSame(2, StoreStatusSnapshot::find($this->store->id)?->needs_rank);

        $trial->delete();
        $this->assertSame(4, StoreStatusSnapshot::find($this->store->id)?->needs_rank);
    }

    #[Test]
    public function a_rolled_back_change_refreshes_nothing_and_a_restore_refreshes(): void
    {
        StoreStatusSnapshot::query()->delete();

        DB::beginTransaction();
        $this->subscription(['end_date' => now()->addDays(30)]);
        DB::rollBack();
        $this->assertNull(StoreStatusSnapshot::find($this->store->id));

        $this->store->delete();
        $this->store->restore();
        $this->assertSame('2026-12-24 12:00:00', $this->computedAt());
    }

    #[Test]
    public function a_failing_refresh_never_breaks_the_write_that_triggered_it(): void
    {
        $this->app->instance(StoreStatusSnapshotWriter::class, new class extends StoreStatusSnapshotWriter
        {
            public function __construct() {}

            public function refresh(Store $store): StoreStatusSnapshot
            {
                throw new RuntimeException('snapshot table is down');
            }

            public function refreshForOwner(User $owner): int
            {
                throw new RuntimeException('snapshot table is down');
            }
        });

        $subscription = $this->subscription(['end_date' => now()->addDays(30)]);
        $branch = Store::create(['user_id' => $this->owner->id, 'name' => 'Branch', 'device_id' => 'WEB-BRANCH-2', 'currency' => 'NGN']);

        $this->assertNotNull($subscription->fresh());
        $this->assertNotNull($branch->fresh());
    }
}
