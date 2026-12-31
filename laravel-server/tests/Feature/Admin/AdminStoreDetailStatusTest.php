<?php

namespace Tests\Feature\Admin;

use App\Models\DeviceQueueReport;
use App\Models\DeviceTableReport;
use App\Models\Store;
use App\Models\User;
use App\Services\Admin\AdminRoleService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreDetailStatusTest extends TestCase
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

        $this->superAdmin = $this->user('super_admin');
        $owner = $this->user('store_owner');
        $this->store = Store::create([
            'user_id' => $owner->id, 'name' => 'Status Store', 'device_id' => 'DRX-MAIN',
            'currency' => 'NGN', 'last_sync_at' => now()->subMinute(),
        ]);
        $this->store->forceFill(['created_at' => now()->subDays(90)])->save();
        DB::table('sales')->insert([
            'id' => (string) Str::uuid(), 'store_id' => $this->store->id, 'transaction_number' => 'TXN-1',
            'cashier_id' => $owner->id, 'total_amount' => 1000, 'amount_paid' => 1000,
            'payment_method' => 'cash', 'created_at' => now()->subHours(2), 'updated_at' => now()->subHours(2),
        ]);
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

    private function adminWith(array $permissions): User
    {
        $role = app(AdminRoleService::class)->createRole('Viewer '.uniqid(), $permissions, $this->superAdmin->id);

        return $this->user(is_array($role) ? ($role['slug'] ?? '') : $role->slug);
    }

    private function detail(User $admin)
    {
        return $this->actingAs($admin)->getJson('/api/v1/admin/stores/'.$this->store->id)->assertOk();
    }

    #[Test]
    public function a_stuck_store_reports_its_status_and_sync_state_and_keeps_the_old_health_string(): void
    {
        DeviceQueueReport::create([
            'store_id' => $this->store->id, 'device_id' => 'DRX-MAIN', 'queue_depth' => 300,
            'stuck_count' => 214, 'stuck_items' => [], 'reported_at' => now()->subMinutes(3),
        ]);

        $response = $this->detail($this->superAdmin);

        $this->assertSame(
            ['sync_failing', 'Sync failing', 214, now()->subHours(2)->toIso8601String(), now()->toIso8601String()],
            [$response->json('operating_status.key'), $response->json('operating_status.label'), $response->json('operating_status.stuck_changes'), $response->json('operating_status.last_sale_at'), $response->json('operating_status.computed_at')],
        );
        $this->assertSame(
            ['stuck', 'red', '214 stuck', 214, 1],
            [$response->json('operational_metrics.sync_state.level'), $response->json('operational_metrics.sync_state.tone'), $response->json('operational_metrics.sync_state.badge'), $response->json('operational_metrics.sync_state.counts.stuck_changes'), $response->json('operational_metrics.sync_state.counts.devices')],
        );
        $this->assertTrue($response->json('operational_metrics.sync_state.table_check_blind_spot'));
        $this->assertSame('Healthy', $response->json('operational_metrics.sync_health'));
    }

    #[Test]
    public function the_sync_state_is_shown_only_to_admins_who_can_see_platform_health(): void
    {
        $dataOnly = $this->detail($this->adminWith(['view_platform_data']));
        $withHealth = $this->detail($this->adminWith(['view_platform_data', 'view_platform_health']));

        $this->assertSame('selling', $dataOnly->json('operating_status.key'));
        $this->assertNull($dataOnly->json('operational_metrics.sync_state'));
        $this->assertArrayNotHasKey('sync_state', $dataOnly->json('operational_metrics'));
        $this->assertSame('Healthy', $dataOnly->json('operational_metrics.sync_health'));
        $this->assertSame('not_measured', $withHealth->json('operational_metrics.sync_state.level'));
    }

    #[Test]
    public function a_store_that_synced_a_minute_ago_with_four_disagreeing_devices_no_longer_reads_as_agreeing(): void
    {
        foreach (range(1, 4) as $device) {
            DeviceTableReport::create([
                'store_id' => $this->store->id, 'device_id' => "DRX-T{$device}", 'diverged_count' => 1,
                'tables' => [['table' => 'sales', 'device_rows' => 9, 'device_version_sum' => 9, 'server_rows' => 7, 'server_version_sum' => 7, 'verdict' => 'diverged']],
                'reported_at' => now()->subMinutes(5),
            ]);
        }

        $response = $this->detail($this->superAdmin);

        $this->assertSame('Healthy', $response->json('operational_metrics.sync_health'));
        $this->assertSame(
            ['differs', 'amber', '4 differ', 4],
            [$response->json('operational_metrics.sync_state.level'), $response->json('operational_metrics.sync_state.tone'), $response->json('operational_metrics.sync_state.badge'), $response->json('operational_metrics.sync_state.counts.amber_devices')],
        );
        $this->assertSame('selling', $response->json('operating_status.key'));
    }
}
