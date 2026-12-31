<?php

namespace Tests\Feature\Admin;

use App\Models\DeviceQueueReport;
use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Admin\StoreStatus\StoreStatusSnapshotWriter;
use Illuminate\Bus\Dispatcher as BusDispatcher;
use Illuminate\Contracts\Bus\Dispatcher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use RuntimeException;
use Tests\TestCase;

class StoreStatusAdminTriggersTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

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

        $this->admin = $this->user('super_admin');
        $this->owner = $this->user('store_owner');
        $this->store = Store::create([
            'user_id' => $this->owner->id, 'name' => 'Main Store', 'device_id' => 'WEB-MAIN',
            'currency' => 'NGN', 'status' => 'Active', 'last_sync_at' => now()->subHour(),
        ]);
        DeviceQueueReport::create([
            'store_id' => $this->store->id, 'device_id' => 'DRX-Q1', 'queue_depth' => 9,
            'stuck_count' => 4, 'stuck_items' => [], 'reported_at' => now()->subMinutes(5),
        ]);
        app(StoreStatusSnapshotWriter::class)->refresh($this->store);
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
            'password' => bcrypt('password'), 'role' => $role, 'is_active' => true,
        ]);
    }

    private function rank(): ?int
    {
        return StoreStatusSnapshot::find($this->store->id)?->needs_rank;
    }

    private function act(string $action): void
    {
        $this->actingAs($this->admin)->postJson("/api/v1/admin/stores/{$this->store->id}/{$action}")->assertOk();
    }

    #[Test]
    public function suspending_and_unsuspending_re_rank_the_store_at_once(): void
    {
        $this->assertSame(1, $this->rank());

        $this->act('suspend');
        $this->assertSame(4, $this->rank());

        $this->act('unsuspend');
        $this->assertSame(1, $this->rank());
    }

    #[Test]
    public function marking_and_unmarking_a_test_store_re_rank_it_at_once(): void
    {
        $this->act('mark-demo');
        $this->assertSame(4, $this->rank());

        $this->act('unmark-demo');
        $this->assertSame(1, $this->rank());
    }

    #[Test]
    public function an_unrelated_store_edit_does_not_refresh_the_snapshot(): void
    {
        Carbon::setTestNow(now()->addMinutes(10));

        $this->store->update(['name' => 'Renamed Store']);

        $this->assertSame('2026-12-24 12:00:00', DB::table('store_status_snapshots')->where('store_id', $this->store->id)->value('computed_at'));
    }

    #[Test]
    public function a_failing_refresh_never_fails_a_suspension(): void
    {
        $this->app->instance(StoreStatusSnapshotWriter::class, new class extends StoreStatusSnapshotWriter
        {
            public function __construct() {}

            public function refresh(Store $store): StoreStatusSnapshot
            {
                throw new RuntimeException('snapshot table is down');
            }
        });

        $this->act('suspend');

        $this->assertSame(Store::STATUS_SUSPENDED, $this->store->fresh()->status);
        $this->assertSame(1, $this->rank());
    }

    #[Test]
    public function a_push_whose_status_refresh_cannot_be_scheduled_still_applies_and_returns_ok(): void
    {
        $this->app->instance(Dispatcher::class, new class($this->app) extends BusDispatcher
        {
            public function dispatchAfterResponse($command, $handler = null)
            {
                throw new RuntimeException('after-response queue unavailable');
            }
        });
        $categoryId = (string) Str::uuid();

        $this->actingAs($this->owner)
            ->withHeaders(['X-Device-Id' => 'DRX-TILL-1'])
            ->postJson('/api/v1/app/sync/push', ['setup' => true, 'changes' => [[
                'table_name' => 'categories', 'operation' => 'INSERT', 'record_id' => $categoryId,
                'payload' => ['id' => $categoryId, 'name' => 'painkillers', 'is_active' => 1, 'store_id' => $this->store->id,
                    'created_at' => now()->toIso8601String(), 'updated_at' => now()->toIso8601String(), '_version' => 1, '_synced' => 0],
            ]]])
            ->assertOk();

        $this->assertSame('painkillers', DB::table('categories')->where('id', $categoryId)->value('name'));
    }
}
