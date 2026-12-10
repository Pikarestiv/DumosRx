<?php

namespace Tests\Feature;

use App\Models\PaymentTransaction;
use App\Models\PermissionGroup;
use App\Models\Store;
use App\Models\Subscription;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Payment\PaymentService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class BillingAccessTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();

        SystemConfig::setVal('subscription_plans', ['tiers' => [
            'pro' => ['price_monthly' => 8000, 'price_yearly' => 80000, 'limits' => ['staff' => 10]],
        ]]);

        $this->owner = User::create([
            'first_name' => 'Owner', 'last_name' => 'User', 'email' => 'billing-owner@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Billing Store', 'device_id' => 'WEB-BILL']);

        $sub = Subscription::create([
            'user_id' => $this->owner->id, 'plan_name' => 'pro', 'start_date' => now()->subDay(),
            'end_date' => now()->addMonth(), 'status' => 'active', 'license_key' => 'DRX-'.Str::random(8),
        ]);
        PaymentTransaction::create([
            'subscription_id' => $sub->id, 'amount' => 8000, 'status' => 'success',
            'provider' => 'paystack', 'provider_reference' => 'REF-OWNER-1',
            'metadata' => ['user_id' => $this->owner->id, 'plan_name' => 'pro'],
        ]);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function staff(string $role, array $permissions): User
    {
        $group = PermissionGroup::create([
            'store_id' => $this->store->id, 'name' => ucfirst($role).' '.Str::random(4),
            'based_on_role' => $role, 'is_default' => false, 'permissions' => $permissions,
        ]);

        return User::create([
            'first_name' => 'Staff', 'last_name' => $role, 'email' => Str::random(6).'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role, 'store_id' => $this->store->id,
            'permission_group_id' => $group->id,
        ]);
    }

    public function test_the_owner_sees_their_billing_history(): void
    {
        $this->actingAs($this->owner)->getJson('/api/v1/subscription/billing-history')
            ->assertOk()
            ->assertJsonPath('transactions.0.reference', 'REF-OWNER-1');
    }

    public function test_staff_with_manage_billing_see_the_owners_billing_history(): void
    {
        $delegate = $this->staff('manager', ['manage_billing']);

        $this->actingAs($delegate)->getJson('/api/v1/subscription/billing-history')
            ->assertOk()
            ->assertJsonCount(1, 'transactions')
            ->assertJsonPath('transactions.0.reference', 'REF-OWNER-1');
    }

    public function test_an_admin_without_manage_billing_is_refused_with_the_shared_message(): void
    {
        $admin = $this->staff('admin', ['manage_staff', 'manage_store_settings', 'factory_reset']);

        foreach ([
            ['GET', '/api/v1/subscription/billing-history'],
            ['GET', '/api/v1/subscription/referral-stats'],
            ['POST', '/api/v1/subscription/pay'],
            ['POST', '/api/v1/subscription/verify'],
            ['POST', '/api/v1/subscription/validate-coupon'],
        ] as [$method, $uri]) {
            $this->actingAs($admin)->json($method, $uri, [])
                ->assertForbidden()
                ->assertJsonPath('message', 'Only the owner, or someone the owner allows, can manage billing.');
        }
    }

    public function test_staff_without_a_permission_group_are_refused(): void
    {
        $loose = User::create([
            'first_name' => 'No', 'last_name' => 'Group', 'email' => 'nogroup@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'admin', 'store_id' => $this->store->id,
        ]);

        $this->actingAs($loose)->getJson('/api/v1/subscription/billing-history')->assertForbidden();
    }

    public function test_subscription_status_stays_open_to_every_staff_member(): void
    {
        $cashier = $this->staff('sales_staff', ['process_sales']);

        $this->actingAs($cashier)->getJson('/api/v1/subscription/status')
            ->assertOk()
            ->assertJsonPath('plan', 'pro');
    }

    public function test_a_delegate_pays_for_the_owners_account_not_their_own(): void
    {
        $delegate = $this->staff('manager', ['manage_billing']);
        $this->mock(PaymentService::class, function ($mock) {
            $mock->shouldReceive('initializeTransaction')->once()
                ->andReturn(['provider' => 'paystack', 'reference' => 'REF-DELEGATE', 'checkout_url' => 'https://paystack.test/pay']);
        });

        $this->actingAs($delegate)->postJson('/api/v1/subscription/pay', ['amount' => 8000, 'plan_name' => 'pro'])
            ->assertOk();

        $txn = PaymentTransaction::where('provider_reference', 'REF-DELEGATE')->firstOrFail();
        $this->assertSame($this->owner->id, $txn->metadata['user_id']);
    }

    public function test_manage_billing_does_not_open_the_cloud_data_reset(): void
    {
        $delegate = $this->staff('manager', ['manage_billing']);

        $this->actingAs($delegate)->postJson('/api/v1/dashboard/reset', ['type' => 'sales', 'password' => 'password'])
            ->assertForbidden();
    }
}
