<?php

namespace Tests\Feature\Admin;

use App\Models\Store;
use App\Models\StoreStatusSnapshot;
use App\Models\User;
use App\Services\Auth\TillTokenRotator;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminUserDetailTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);
        $this->travelTo(now()->setDate(2026, 12, 20)->setTime(12, 0));
        $this->superAdmin = $this->makeUser('super_admin');

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function makeUser(string $role, array $attributes = []): User
    {
        return User::create(array_merge([
            'first_name' => 'User', 'last_name' => uniqid(), 'email' => uniqid('u').'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role,
        ], $attributes));
    }

    private function makeStore(User $owner, string $name, array $attributes = []): Store
    {
        return Store::create(array_merge(['user_id' => $owner->id, 'name' => $name, 'device_id' => uniqid('DRX-')], $attributes));
    }

    private function show(User $target, ?User $as = null)
    {
        return $this->actingAs($as ?? $this->superAdmin)->getJson("/api/v1/admin/users/{$target->id}");
    }

    #[Test]
    public function an_owner_detail_lists_every_store_with_plan_and_staff_and_counts_live_sign_in_devices(): void
    {
        $owner = $this->makeUser('store_owner', ['phone' => '08031234567', 'last_login_at' => now()->subDay()]);
        $main = $this->makeStore($owner, 'Main', ['currency' => 'NGN']);
        $annex = $this->makeStore($owner, 'Annex');
        StoreStatusSnapshot::updateOrCreate(['store_id' => $main->id], [
            'operating_status' => 'selling', 'sync_level' => 'agrees', 'needs_rank' => 5, 'computed_at' => now(),
            'plan_name' => 'pro', 'plan_ends_at' => now()->addMonth(), 'plan_is_trial' => false,
        ]);
        $this->makeUser('sales_staff', ['store_id' => $main->id]);
        $this->makeUser('specialist', ['store_id' => $main->id]);
        $this->makeUser('agent', ['store_id' => $main->id]);
        $this->makeUser('sales_staff', ['store_id' => $main->id, 'is_active' => false]);
        $owner->createToken('Client App');
        $owner->createToken('admin-refresh', ['refresh']);
        $owner->createToken('web');
        $owner->createToken('Impersonation Token');
        $owner->createToken(TillTokenRotator::ROTATED_NAME);
        $owner->createToken('web', ['*'], now()->subMinute());

        $data = $this->show($owner)->assertOk()->json('data');

        $this->assertSame($owner->id, $data['id']);
        $this->assertSame('2348031234567', $data['owner_whatsapp']);
        $this->assertSame(['devices' => 2, 'last_login_at' => now()->subDay()->toIso8601String()], [
            'devices' => $data['sign_in']['devices'], 'last_login_at' => $data['sign_in']['last_login_at'],
        ]);
        $byId = collect($data['stores'])->keyBy('id');
        $this->assertSame(['pro', now()->addMonth()->toIso8601String(), false, 2, 'selling'], [
            $byId[$main->id]['plan_name'], $byId[$main->id]['plan_ends_at'], $byId[$main->id]['plan_is_trial'],
            $byId[$main->id]['staff_count'], $byId[$main->id]['status']['key'],
        ]);
        $this->assertSame(0, $byId[$annex->id]['staff_count']);
        $this->assertArrayNotHasKey('looks_after_stores', $data);
        $this->assertIsArray($data['permissions']);
    }

    #[Test]
    public function a_team_member_detail_lists_the_stores_they_look_after(): void
    {
        $agent = $this->makeUser('agent');
        $owner = $this->makeUser('store_owner', ['account_manager_id' => $agent->id]);
        $this->makeStore($owner, 'Zebra');
        $this->makeStore($owner, 'Alpha');
        $this->makeStore($owner, 'Gone')->delete();
        $this->makeStore($this->makeUser('store_owner'), 'Someone else');

        $data = $this->show($agent)->assertOk()->json('data');

        $this->assertSame(['Alpha', 'Zebra'], array_column($data['looks_after_stores'], 'name'));
        $this->assertSame(2, $data['looks_after']);
        $this->assertSame([], $data['stores']);
    }

    #[Test]
    public function an_agent_caller_sees_the_detail_without_permissions(): void
    {
        $agent = $this->makeUser('agent');
        $owner = $this->makeUser('store_owner');
        $this->makeStore($owner, 'Main');

        $data = $this->show($owner, $agent)->assertOk()->json('data');

        $this->assertSame($owner->id, $data['id']);
        $this->assertArrayNotHasKey('permissions', $data);
        $this->assertFalse($data['is_self']);
    }

    #[Test]
    public function a_store_owner_cannot_read_the_endpoint(): void
    {
        $owner = $this->makeUser('store_owner');

        $this->show($this->superAdmin, $owner)->assertForbidden();
    }

    #[Test]
    public function a_deleted_or_unknown_user_is_404(): void
    {
        $owner = $this->makeUser('store_owner');
        $owner->delete();

        $this->show($owner)->assertNotFound();
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users/not-a-user')->assertNotFound();
    }

    #[Test]
    public function the_export_route_is_not_swallowed_by_the_detail_route(): void
    {
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users/export')->assertOk()->assertJsonStructure(['rows', 'meta']);
    }
}
