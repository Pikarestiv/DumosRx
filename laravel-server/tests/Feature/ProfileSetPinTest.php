<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class ProfileSetPinTest extends TestCase
{
    use RefreshDatabase;

    protected User $owner;

    protected User $staff;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);

        $this->owner = User::create([
            'first_name' => 'Store', 'last_name' => 'Owner',
            'email' => 'owner@dumosrx.com', 'password' => bcrypt('password'),
            'role' => 'store_owner', 'is_active' => true, 'pin' => User::hashPin('1111'),
        ]);

        $store = Store::create([
            'user_id' => $this->owner->id,
            'name' => 'Owner Store',
            'store_slug' => 'owner-store',
            'device_id' => 'WEB-OWNER',
        ]);

        $this->staff = User::create([
            'first_name' => 'Shop', 'last_name' => 'Staff',
            'email' => 'staff@dumosrx.com', 'password' => bcrypt('password'),
            'username' => 'staff', 'role' => 'sales_staff',
            'store_id' => $store->id, 'pin' => User::hashPin('2222'),
        ]);
    }

    public function test_it_replaces_only_the_signed_in_users_pin(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/api/v1/profile/set-pin', ['pin' => '8642', 'user_id' => $this->staff->id])
            ->assertOk();

        $this->assertTrue(Hash::check('8642', $this->owner->fresh()->pin));
        $this->assertFalse(Hash::check('1111', $this->owner->fresh()->pin));
        $this->assertTrue(Hash::check('2222', $this->staff->fresh()->pin));
    }

    public function test_it_moves_the_sync_version_so_other_devices_pull_the_new_pin(): void
    {
        $before = (int) DB::table('users')->where('id', $this->owner->id)->value('_version');

        $this->actingAs($this->owner)
            ->postJson('/api/v1/profile/set-pin', ['pin' => '8642'])
            ->assertOk();

        $this->assertSame($before + 1, (int) DB::table('users')->where('id', $this->owner->id)->value('_version'));
    }

    public function test_it_refuses_a_pin_that_is_not_exactly_four_digits(): void
    {
        foreach (['abcd', '12a4', '123', '12345', '', null] as $pin) {
            $this->actingAs($this->owner)
                ->postJson('/api/v1/profile/set-pin', ['pin' => $pin])
                ->assertStatus(422)
                ->assertJsonValidationErrors('pin');
        }

        $this->assertTrue(Hash::check('1111', $this->owner->fresh()->pin));
    }

    public function test_it_requires_a_signed_in_user(): void
    {
        $this->postJson('/api/v1/profile/set-pin', ['pin' => '8642'])->assertUnauthorized();

        $this->assertTrue(Hash::check('1111', $this->owner->fresh()->pin));
    }

    public function test_a_throwaway_sign_in_resets_the_pin_and_leaves_the_devices_tokens_working(): void
    {
        $deviceToken = $this->owner->createToken('web');
        $deviceToken->accessToken->forceFill(['device_id' => 'DRX-TILL0001'])->save();
        $graceToken = $this->owner->createToken('till-rotated');
        $graceToken->accessToken->forceFill(['device_id' => 'DRX-TILL0001', 'expires_at' => now()->addMinutes(30)])->save();

        $temporary = $this->postJson('/api/v1/login', [
            'email' => 'owner@dumosrx.com', 'password' => 'password', 'device_name' => 'PIN reset',
        ])->assertOk()->json('token');

        $this->withToken($temporary)->postJson('/api/v1/profile/set-pin', ['pin' => '8642'])->assertOk();
        $this->withToken($temporary)->postJson('/api/v1/logout')->assertOk();
        $this->app['auth']->forgetGuards();

        $this->assertTrue(Hash::check('8642', $this->owner->fresh()->pin));
        $this->assertSame(2, $this->owner->tokens()->count());
        $this->withToken($deviceToken->plainTextToken)->getJson('/api/v1/user')->assertOk();
        $this->app['auth']->forgetGuards();
        $this->withToken($temporary)->getJson('/api/v1/user')->assertUnauthorized();
    }

    public function test_a_throwaway_sign_in_carrying_the_tills_device_id_would_end_the_tills_grace_token(): void
    {
        $graceToken = $this->owner->createToken('till-rotated');
        $graceToken->accessToken->forceFill(['device_id' => 'DRX-TILL0001', 'expires_at' => now()->addMinutes(30)])->save();

        $temporary = $this->withHeaders(['X-Device-Id' => 'DRX-TILL0001'])->postJson('/api/v1/login', [
            'email' => 'owner@dumosrx.com', 'password' => 'password', 'device_name' => 'PIN reset',
        ])->assertOk()->json('token');
        $this->withToken($temporary)->postJson('/api/v1/logout')->assertOk();

        $this->assertSame(0, $this->owner->tokens()->count());
    }

    public function test_it_is_rate_limited_per_user(): void
    {
        for ($i = 0; $i < 60; $i++) {
            $this->actingAs($this->owner)
                ->postJson('/api/v1/profile/set-pin', ['pin' => '8642'])
                ->assertOk();
        }

        $this->actingAs($this->owner)
            ->postJson('/api/v1/profile/set-pin', ['pin' => '9753'])
            ->assertStatus(429);

        $this->assertTrue(Hash::check('8642', $this->owner->fresh()->pin));
    }
}
