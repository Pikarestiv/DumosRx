<?php

namespace Tests\Feature\Admin;

use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class DeactivatedOwnerTillTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    private User $owner;

    private User $staff;

    private Store $store;

    private string $ownerTillToken;

    private string $staffToken;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);
        SystemConfig::setVal('subscription_plans', [
            'tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1, 'staff' => -1]]],
        ]);

        $this->superAdmin = $this->makeUser('super_admin', 'super@dumosrx.com');
        $this->owner = $this->makeUser('store_owner', 'owner@dumosrx.com');
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Ifeanyi Pharmacy', 'device_id' => 'DRX-OWNER-TILL', 'status' => 'Active']);
        $this->staff = $this->makeUser('sales_staff', 'staff@dumosrx.com', $this->store->id);

        $this->ownerTillToken = $this->owner->createToken('web')->plainTextToken;
        $this->staffToken = $this->staff->createToken('web')->plainTextToken;

        $this->withoutMiddleware([
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function makeUser(string $role, string $email, ?string $storeId = null): User
    {
        $user = User::create([
            'first_name' => ucfirst(explode('@', $email)[0]), 'last_name' => 'Test', 'email' => $email,
            'password' => bcrypt('password'), 'role' => $role, 'store_id' => $storeId, 'email_verified_at' => now(),
        ]);
        $user->forceFill(['is_active' => true])->save();

        return $user;
    }

    private function pullWith(string $token): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withToken($token)
            ->withHeader('X-Store-Id', $this->store->id)
            ->postJson('/api/v1/app/sync/pull?setup=1', ['last_synced' => ['stores' => '']]);
    }

    private function adminPost(string $action, User $target): void
    {
        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$target->id}/{$action}")->assertOk();
    }

    #[Test]
    public function a_till_on_the_owners_token_is_refused_while_the_owner_is_off_and_a_staff_token_on_the_same_store_keeps_working(): void
    {
        $this->pullWith($this->ownerTillToken)->assertOk();

        $this->adminPost('deactivate', $this->owner);

        $this->pullWith($this->ownerTillToken)
            ->assertStatus(403)
            ->assertJsonPath('message', 'ACCOUNT_SUSPENDED');
        $this->pullWith($this->staffToken)->assertOk();
        $this->assertSame('Active', $this->store->fresh()->status);
    }

    #[Test]
    public function turning_the_owner_back_on_lets_the_same_till_token_pull_again_with_the_store_still_active(): void
    {
        $this->adminPost('deactivate', $this->owner);
        $this->pullWith($this->ownerTillToken)->assertStatus(403);

        $this->adminPost('reactivate', $this->owner);

        $stores = $this->pullWith($this->ownerTillToken)->assertOk()->json('changes.stores');
        $this->assertSame([[$this->store->id, 'Active']], array_map(fn ($row) => [$row['id'], $row['status']], $stores));
    }

    #[Test]
    public function deactivating_the_owner_keeps_their_till_tokens(): void
    {
        $tokens = $this->owner->tokens()->count();

        $this->adminPost('deactivate', $this->owner);

        $this->assertSame($tokens, $this->owner->tokens()->count());
    }
}
