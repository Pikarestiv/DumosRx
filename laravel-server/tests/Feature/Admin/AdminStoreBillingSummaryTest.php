<?php

namespace Tests\Feature\Admin;

use App\Models\PaymentTransaction;
use App\Models\Store;
use App\Models\Subscription;
use App\Models\User;
use App\Services\Admin\AdminRoleService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreBillingSummaryTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    private User $owner;

    private Store $store;

    private Subscription $subscription;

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
        $this->owner = $this->user('store_owner');
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Billed Store', 'device_id' => 'DRX-BILLED', 'currency' => 'NGN']);
        $this->subscription = $this->subscriptionFor($this->owner);
    }

    #[Test]
    public function only_successful_payments_are_summed_and_each_currency_stays_apart(): void
    {
        $this->payment(8000, 'NGN', 'success');
        $this->payment(16000.5, 'NGN', 'success');
        $this->payment(5000, 'XAF', 'success');
        $this->payment(99000, 'NGN', 'failed');
        $this->payment(99000, 'NGN', 'pending');
        $this->payment(99000, 'NGN', 'abandoned');

        $this->assertSame(
            ['paid_by_currency' => ['NGN' => 24000.5, 'XAF' => 5000], 'payments_count' => 3],
            $this->detail($this->superAdmin)->json('billing_summary'),
        );
    }

    #[Test]
    public function payments_tied_to_the_owner_only_through_metadata_are_included_and_other_owners_are_not(): void
    {
        $this->payment(3000, 'NGN', 'success', ['user_id' => $this->owner->id], null);
        $stranger = $this->user('store_owner');
        $this->payment(70000, 'NGN', 'success', [], $this->subscriptionFor($stranger)->id);
        $this->payment(70000, 'NGN', 'success', ['user_id' => $stranger->id], null);

        $this->assertSame(
            ['paid_by_currency' => ['NGN' => 3000], 'payments_count' => 1],
            $this->detail($this->superAdmin)->json('billing_summary'),
        );
    }

    #[Test]
    public function an_owner_who_never_paid_has_an_empty_summary(): void
    {
        $this->payment(8000, 'NGN', 'failed');

        $response = $this->detail($this->superAdmin);

        $this->assertSame(['paid_by_currency' => [], 'payments_count' => 0], $response->json('billing_summary'));
        $this->assertInstanceOf(\stdClass::class, json_decode($response->getContent())->billing_summary->paid_by_currency);
    }

    #[Test]
    public function the_summary_is_absent_without_view_platform_revenue(): void
    {
        $this->payment(8000, 'NGN', 'success');
        $role = app(AdminRoleService::class)->createRole('Data only', ['view_platform_data'], $this->superAdmin->id);
        $withRevenue = app(AdminRoleService::class)->createRole('Revenue viewer', ['view_platform_data', 'view_platform_revenue'], $this->superAdmin->id);

        $this->detail($this->user($role->slug))->assertJsonMissingPath('billing_summary');
        $this->assertSame(1, $this->detail($this->user($withRevenue->slug))->json('billing_summary.payments_count'));
    }

    #[Test]
    public function the_billing_cycle_comes_from_the_newest_successful_payment(): void
    {
        $this->payment(8000, 'NGN', 'success', ['billing_cycle' => 'yearly'], 'default', now()->subDays(40));
        $this->payment(8000, 'NGN', 'success', ['billing_cycle' => 'monthly'], 'default', now()->subDays(5));
        $this->payment(8000, 'NGN', 'failed', ['billing_cycle' => 'yearly'], 'default', now()->subDay());

        $this->assertSame('monthly', $this->detail($this->superAdmin)->json('plan_summary.billing_cycle'));
    }

    #[Test]
    public function an_online_checkout_payment_gives_its_interval_as_the_billing_cycle(): void
    {
        $this->payment(8000, 'NGN', 'success', ['billing_cycle' => 'monthly'], 'default', now()->subDays(40));
        $this->payment(80000, 'NGN', 'success', ['interval' => 'yearly', 'plan_name' => 'Pro'], 'default', now()->subDays(5));

        $this->assertSame('yearly', $this->detail($this->superAdmin)->json('plan_summary.billing_cycle'));
    }

    #[Test]
    public function the_billing_cycle_is_null_when_the_newest_payment_does_not_say(): void
    {
        $this->payment(8000, 'NGN', 'success', ['billing_cycle' => 'yearly'], 'default', now()->subDays(40));
        $this->payment(8000, 'NGN', 'success', ['plan_name' => 'Pro'], 'default', now()->subDays(5));

        $detail = $this->detail($this->superAdmin);
        $this->assertNull($detail->json('plan_summary.billing_cycle'));
        $this->assertArrayHasKey('billing_cycle', $detail->json('plan_summary'));
    }

    private function detail(User $admin)
    {
        return $this->actingAs($admin)->getJson('/api/v1/admin/stores/'.$this->store->id)->assertOk();
    }

    private function payment(float $amount, string $currency, string $status, array $metadata = [], ?string $subscriptionId = 'default', $at = null): void
    {
        $payment = PaymentTransaction::create([
            'subscription_id' => $subscriptionId === 'default' ? $this->subscription->id : $subscriptionId,
            'provider' => 'paystack', 'provider_reference' => 'ref-'.Str::random(10), 'amount' => $amount,
            'currency' => $currency, 'status' => $status, 'metadata' => $metadata,
        ]);

        if ($at) {
            $payment->forceFill(['created_at' => $at])->save();
        }
    }

    private function subscriptionFor(User $owner): Subscription
    {
        return Subscription::create([
            'user_id' => $owner->id, 'plan_name' => 'pro', 'start_date' => now(), 'end_date' => now()->addMonth(),
            'status' => 'active', 'license_key' => 'LIC-'.Str::random(10), 'is_trial' => false,
        ]);
    }

    private function user(string $role): User
    {
        return User::create([
            'first_name' => 'A', 'last_name' => 'B', 'email' => $role.'-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $role,
        ]);
    }
}
