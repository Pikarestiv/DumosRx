<?php

namespace Tests\Feature\Admin;

use App\Models\Store;
use App\Models\User;
use App\Services\Admin\AdminUserService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Illuminate\Validation\ValidationException;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminDeactivationGuardsTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    private User $secondSuperAdmin;

    private User $platformAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);
        $this->superAdmin = $this->makeUser('super_admin');
        $this->secondSuperAdmin = $this->makeUser('super_admin');
        $this->platformAdmin = $this->makeUser('platform_admin');

        $this->withoutMiddleware([
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function makeUser(string $role): User
    {
        return User::create([
            'first_name' => ucfirst($role), 'last_name' => uniqid(), 'email' => uniqid($role).'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role, 'email_verified_at' => now(),
        ])->refresh();
    }

    private function deactivate(User $actor, User $target): TestResponse
    {
        return $this->actingAs($actor)->postJson("/api/v1/admin/users/{$target->id}/deactivate");
    }

    private function withBearer(User $user, string $path): TestResponse
    {
        $token = $user->createToken('web')->plainTextToken;
        $this->app['auth']->forgetGuards();

        return $this->withToken($token)->getJson($path);
    }

    #[Test]
    public function a_platform_admin_cannot_turn_off_a_super_admin(): void
    {
        $this->deactivate($this->platformAdmin, $this->secondSuperAdmin)
            ->assertForbidden()
            ->assertJsonPath('message', 'Only a super admin can turn off another super admin.');

        $this->assertTrue($this->secondSuperAdmin->fresh()->is_active);
    }

    #[Test]
    public function a_platform_admin_can_still_turn_off_an_owner_and_another_platform_admin(): void
    {
        $owner = $this->makeUser('store_owner');
        Store::create(['user_id' => $owner->id, 'name' => 'Main', 'device_id' => 'DRX-GUARD']);
        $colleague = $this->makeUser('platform_admin');

        $this->deactivate($this->platformAdmin, $owner)->assertOk();
        $this->deactivate($this->platformAdmin, $colleague)->assertOk();

        $this->assertSame([false, false], [$owner->fresh()->is_active, $colleague->fresh()->is_active]);
    }

    #[Test]
    public function a_super_admin_can_turn_off_another_super_admin_while_one_stays_active(): void
    {
        $this->deactivate($this->superAdmin, $this->secondSuperAdmin)->assertOk();

        $this->assertFalse($this->secondSuperAdmin->fresh()->is_active);
    }

    #[Test]
    public function a_platform_admin_gets_the_same_403_whether_or_not_another_super_admin_is_active(): void
    {
        $this->secondSuperAdmin->forceFill(['is_active' => false])->save();

        $this->deactivate($this->platformAdmin, $this->superAdmin)
            ->assertForbidden()
            ->assertJsonPath('message', 'Only a super admin can turn off another super admin.');

        $this->assertTrue($this->superAdmin->fresh()->is_active);
    }

    #[Test]
    public function when_two_super_admins_turn_each_other_off_the_second_is_refused_so_one_stays_active(): void
    {
        $this->deactivate($this->superAdmin, $this->secondSuperAdmin)->assertOk();

        $this->actingAs($this->secondSuperAdmin);
        try {
            app(AdminUserService::class)->deactivateUser($this->superAdmin->id);
            $this->fail('The second deactivation should have been refused.');
        } catch (ValidationException $e) {
            $this->assertSame(['There must always be at least one super admin.'], $e->errors()['user']);
        }

        $this->assertSame([true, false], [$this->superAdmin->fresh()->is_active, $this->secondSuperAdmin->fresh()->is_active]);
    }

    #[Test]
    public function a_platform_admin_cannot_turn_a_super_admin_back_on(): void
    {
        $this->secondSuperAdmin->forceFill(['is_active' => false])->save();

        $this->actingAs($this->platformAdmin)->postJson("/api/v1/admin/users/{$this->secondSuperAdmin->id}/reactivate")
            ->assertForbidden()
            ->assertJsonPath('message', 'Only a super admin can turn a super admin back on.');

        $this->assertFalse($this->secondSuperAdmin->fresh()->is_active);
    }

    #[Test]
    public function a_super_admin_can_turn_a_super_admin_back_on_and_a_platform_admin_can_turn_an_owner_back_on(): void
    {
        $owner = $this->makeUser('store_owner');
        $owner->forceFill(['is_active' => false])->save();
        $this->secondSuperAdmin->forceFill(['is_active' => false])->save();

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$this->secondSuperAdmin->id}/reactivate")->assertOk();
        $this->actingAs($this->platformAdmin)->postJson("/api/v1/admin/users/{$owner->id}/reactivate")->assertOk();

        $this->assertSame([true, true], [$this->secondSuperAdmin->fresh()->is_active, $owner->fresh()->is_active]);
    }

    #[Test]
    public function turning_yourself_off_is_still_refused(): void
    {
        $this->deactivate($this->superAdmin, $this->superAdmin)
            ->assertStatus(422)
            ->assertJsonPath('message', 'You cannot deactivate your own account.');
    }

    #[Test]
    public function a_turned_off_super_admins_existing_token_is_refused(): void
    {
        $this->withBearer($this->secondSuperAdmin, '/api/v1/admin/users')->assertOk();

        $this->secondSuperAdmin->forceFill(['is_active' => false])->save();

        $this->withBearer($this->secondSuperAdmin, '/api/v1/admin/users')
            ->assertForbidden()
            ->assertJsonPath('message', 'ACCOUNT_SUSPENDED');
    }

    #[Test]
    public function an_active_super_admin_and_an_impersonation_token_are_untouched(): void
    {
        $owner = $this->makeUser('store_owner');
        $store = Store::create(['user_id' => $owner->id, 'name' => 'Main', 'device_id' => 'DRX-IMP', 'status' => 'Active']);

        $this->withBearer($this->superAdmin, '/api/v1/admin/users')->assertOk();

        $impersonation = $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/stores/{$store->id}/impersonate")->assertOk();
        $this->app['auth']->forgetGuards();
        $this->withToken($impersonation->json('token'))->getJson('/api/v1/user', ['X-Store-Id' => $store->id])->assertOk();
    }
}
