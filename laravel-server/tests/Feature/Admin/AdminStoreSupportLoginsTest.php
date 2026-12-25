<?php

namespace Tests\Feature\Admin;

use App\Models\Store;
use App\Models\User;
use App\Services\Admin\AdminRoleService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreSupportLoginsTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);

        $this->superAdmin = $this->user('super_admin');
        $owner = $this->user('store_owner');
        $this->store = Store::create(['user_id' => $owner->id, 'name' => 'Support Store', 'device_id' => 'DRX-SUPPORT', 'currency' => 'NGN']);
        $this->user('cashier', $this->store->id);
    }

    #[Test]
    public function a_platform_admin_tied_to_the_store_is_left_out_of_the_staff_counts(): void
    {
        $this->user('platform_admin', $this->store->id);

        $detail = $this->detail($this->superAdmin);

        $this->assertSame(1, $detail->json('counts.staff'));
        $this->assertSame(1, $detail->json('operational_metrics.staff_count'));
        $this->assertSame(['count' => 1, 'includes_viewer' => false], $detail->json('support_access'));
    }

    #[Test]
    public function includes_viewer_is_true_only_for_the_support_login_itself(): void
    {
        $viewerRole = app(AdminRoleService::class)->createRole('Support viewer', ['view_platform_data'], $this->superAdmin->id);
        $viewer = $this->user($viewerRole->slug, $this->store->id);
        $other = $this->user('platform_admin');

        $this->assertSame(['count' => 1, 'includes_viewer' => true], $this->detail($viewer)->json('support_access'));
        $this->assertSame(['count' => 1, 'includes_viewer' => false], $this->detail($other)->json('support_access'));
        $this->assertSame(1, $this->detail($viewer)->json('counts.staff'));
    }

    #[Test]
    public function ordinary_staff_including_a_store_admin_still_count_and_there_is_no_support_access_without_a_support_login(): void
    {
        $this->user('admin', $this->store->id);

        $detail = $this->detail($this->superAdmin);

        $this->assertSame(2, $detail->json('counts.staff'));
        $this->assertSame(2, $detail->json('operational_metrics.staff_count'));
        $this->assertSame(['count' => 0, 'includes_viewer' => false], $detail->json('support_access'));
    }

    #[Test]
    public function user_rows_flag_support_logins_and_nobody_else(): void
    {
        $support = $this->user('platform_admin', $this->store->id);

        $rows = collect($this->actingAs($this->superAdmin)
            ->getJson('/api/v1/admin/users?store_id='.$this->store->id.'&per_page=50')
            ->assertOk()
            ->json('data'))->keyBy('id');

        $this->assertTrue($rows[$support->id]['is_support_login']);
        $this->assertSame([false, false], $rows->except($support->id)->pluck('is_support_login')->values()->all());
        $this->assertCount(3, $rows);
        $this->assertFalse(collect($this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users?account_type=platform')->json('data'))
            ->firstWhere('id', $this->superAdmin->id)['is_support_login']);
    }

    private function detail(User $admin)
    {
        return $this->actingAs($admin)->getJson('/api/v1/admin/stores/'.$this->store->id)->assertOk();
    }

    private function user(string $role, ?string $storeId = null): User
    {
        return User::create([
            'first_name' => 'A', 'last_name' => $role, 'email' => $role.'-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role, 'store_id' => $storeId,
        ]);
    }
}
