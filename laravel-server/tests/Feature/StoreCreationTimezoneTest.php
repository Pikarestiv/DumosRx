<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class StoreCreationTimezoneTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function user(string $email, string $role): User
    {
        return User::create([
            'first_name' => 'A', 'last_name' => 'B', 'email' => $email,
            'password' => bcrypt('password'), 'role' => $role,
        ]);
    }

    #[Test]
    public function a_store_registered_by_an_admin_gets_the_lagos_time_zone_of_its_naira_default(): void
    {
        $admin = $this->user('super@dumosrx.com', 'super_admin');

        $this->actingAs($admin)->postJson('/api/v1/admin/stores', [
            'first_name' => 'New', 'last_name' => 'Owner', 'email' => 'new-owner@dumosrx.com',
            'username' => 'newowner', 'phone' => '08030000000', 'password' => 'Password123!',
            'store_name' => 'Admin Registered Store',
        ])->assertSuccessful();

        $this->assertSame('Africa/Lagos', Store::where('name', 'Admin Registered Store')->value('timezone'));
    }

    #[Test]
    public function a_store_an_owner_adds_gets_a_time_zone_from_its_currency(): void
    {
        $owner = $this->user('owner@dumosrx.com', 'store_owner');
        SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['limits' => ['stores' => -1]]]]);

        $this->actingAs($owner)->postJson('/api/v1/stores', ['name' => 'Added Store'])->assertCreated();

        $this->assertSame('Africa/Lagos', Store::where('name', 'Added Store')->value('timezone'));
    }

    #[Test]
    public function a_self_registered_store_gets_a_time_zone_from_its_currency(): void
    {
        $this->postJson('/api/v1/register', [
            'first_name' => 'Self', 'last_name' => 'Signup', 'email' => 'self@dumosrx.com',
            'username' => 'selfsignup', 'phone' => '08030000001', 'password' => 'Password123!',
            'password_confirmation' => 'Password123!', 'pin' => '1234', 'store_name' => 'Self Registered Store',
        ])->assertSuccessful();

        $this->assertSame('Africa/Lagos', Store::where('name', 'Self Registered Store')->value('timezone'));
    }

    #[Test]
    public function a_store_created_with_a_cfa_currency_gets_douala_and_an_explicit_time_zone_is_kept(): void
    {
        $owner = $this->user('owner@dumosrx.com', 'store_owner');

        $douala = Store::create(['user_id' => $owner->id, 'name' => 'Douala', 'device_id' => 'WEB-D', 'currency' => 'XAF']);
        $explicit = Store::create(['user_id' => $owner->id, 'name' => 'Explicit', 'device_id' => 'WEB-E', 'currency' => 'XAF', 'timezone' => 'Europe/London']);
        $unknown = Store::create(['user_id' => $owner->id, 'name' => 'Unknown', 'device_id' => 'WEB-U', 'currency' => 'USD']);

        $this->assertSame('Africa/Douala', $douala->fresh()->timezone);
        $this->assertSame('Europe/London', $explicit->fresh()->timezone);
        $this->assertSame('UTC', $unknown->fresh()->timezone);
    }
}
