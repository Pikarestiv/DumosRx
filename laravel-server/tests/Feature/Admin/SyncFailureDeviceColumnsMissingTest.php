<?php

namespace Tests\Feature\Admin;

use App\Models\Store;
use App\Models\SyncFailure;
use App\Models\User;
use App\Services\Sync\SyncFailureRecorder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Schema;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class SyncFailureDeviceColumnsMissingTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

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

        $this->superAdmin = User::create([
            'first_name' => 'A', 'last_name' => 'B', 'email' => 'super-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'super_admin',
        ]);
        $this->store = Store::create([
            'user_id' => $this->superAdmin->id, 'name' => 'Pre-migration Store', 'device_id' => 'DRX-'.uniqid(),
            'currency' => 'NGN', 'last_sync_at' => now()->subMinute(),
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function refuse(): void
    {
        app(SyncFailureRecorder::class)->recordPushOutcome(
            [['table_name' => 'products', 'record_id' => 'p1', 'reason' => 'forbidden']],
            [['table_name' => 'products', 'record_id' => 'p1', 'operation' => 'INSERT']],
            $this->store->id, null, 0, [], 'DRX-TILL', '0.0.43',
        );
    }

    private function health()
    {
        return $this->actingAs($this->superAdmin)->getJson("/api/v1/admin/sync/stores/{$this->store->id}")->assertOk();
    }

    #[Test]
    public function before_the_migration_a_refusal_is_still_saved_and_the_store_sync_health_still_loads(): void
    {
        (require database_path('migrations/2026_12_25_000001_add_device_columns_to_sync_failures_table.php'))->down();
        $this->assertFalse(Schema::hasColumn('sync_failures', 'device_id'));

        $this->refuse();
        $response = $this->health();

        $this->assertSame(['products', 'p1', 'forbidden'], [SyncFailure::sole()->table_name, SyncFailure::sole()->record_id, SyncFailure::sole()->reason]);
        $this->assertSame([['reason' => 'forbidden', 'count' => 1, 'tables' => ['products'], 'last_at' => now()->toIso8601String(), 'device_id' => null, 'device_label' => null]], $response->json('reasons'));
        $this->assertSame([null, null], [$response->json('failures.data.0.device_id'), $response->json('failures.data.0.app_version')]);
    }

    #[Test]
    public function after_the_migration_the_refusal_names_its_device_and_bundle(): void
    {
        $this->refuse();
        $response = $this->health();

        $this->assertSame(['DRX-TILL', '0.0.43'], [SyncFailure::sole()->device_id, SyncFailure::sole()->app_version]);
        $this->assertSame('DRX-TILL', $response->json('reasons.0.device_id'));
        $this->assertSame(['DRX-TILL', '0.0.43'], [$response->json('failures.data.0.device_id'), $response->json('failures.data.0.app_version')]);
    }
}
