<?php

namespace Tests\Feature\Admin;

use App\Models\PaymentTransaction;
use App\Models\Store;
use App\Models\Subscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreBillingHistoryFieldsTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-17 10:00:00', 'UTC'));
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);

        $this->superAdmin = $this->user('super_admin');
        $this->owner = $this->user('store_owner');
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Billed', 'device_id' => 'DRX-'.uniqid()]);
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

    private function subscription(string $endDate): Subscription
    {
        return Subscription::create([
            'user_id' => $this->owner->id, 'plan_name' => 'pro', 'start_date' => now(), 'end_date' => $endDate,
            'status' => 'active', 'license_key' => 'LIC-'.uniqid(), 'is_trial' => false,
        ]);
    }

    private function payment(?Subscription $subscription, string $provider, array $metadata): PaymentTransaction
    {
        return PaymentTransaction::create([
            'subscription_id' => $subscription?->id, 'provider' => $provider, 'provider_reference' => 'ref-'.uniqid(),
            'amount' => 8000, 'currency' => 'NGN', 'status' => 'success', 'metadata' => $metadata,
        ]);
    }

    private function onlyTransaction(): array
    {
        $transactions = $this->actingAs($this->superAdmin)
            ->getJson("/api/v1/admin/stores/{$this->store->id}/billing-history")->assertOk()->json('transactions');
        $this->assertCount(1, $transactions);

        return $transactions[0];
    }

    #[Test]
    public function a_manual_activation_carries_its_cycle_method_and_paid_to_date(): void
    {
        $this->payment($this->subscription('2027-01-17 10:00:00'), 'bank_transfer', [
            'plan_name' => 'Pro', 'billing_cycle' => 'monthly', 'payment_method' => 'transfer',
        ]);

        $row = $this->onlyTransaction();

        $this->assertSame(['monthly', 'transfer', '2027-01-17'], [$row['billing_cycle'], $row['payment_method'], $row['period_end']]);
        $this->assertSame(['Pro Plan', '₦8,000', 'Success'], [$row['desc'], $row['amount'], $row['status']]);
    }

    #[Test]
    public function a_paystack_payment_uses_its_interval_and_channel(): void
    {
        $this->payment($this->subscription('2027-12-17 10:00:00'), 'paystack', [
            'plan_name' => 'Pro', 'interval' => 'yearly', 'user_id' => $this->owner->id,
            'verification_data' => ['channel' => 'card', 'receipt_url' => null],
        ]);

        $row = $this->onlyTransaction();

        $this->assertSame(['yearly', 'card', '2027-12-17'], [$row['billing_cycle'], $row['payment_method'], $row['period_end']]);
    }

    #[Test]
    public function the_fields_are_null_when_nothing_records_them(): void
    {
        $this->payment(null, 'paystack', ['plan_name' => 'Pro', 'user_id' => $this->owner->id]);

        $row = $this->onlyTransaction();

        $this->assertSame([null, null, null], [$row['billing_cycle'], $row['payment_method'], $row['period_end']]);
    }

    #[Test]
    public function a_manual_activation_without_a_chosen_method_reads_as_a_transfer(): void
    {
        $this->payment($this->subscription('2027-01-17 10:00:00'), 'bank_transfer', ['plan_name' => 'Pro', 'billing_cycle' => 'monthly']);

        $this->assertSame('transfer', $this->onlyTransaction()['payment_method']);
    }

    #[Test]
    public function the_store_page_recent_transactions_carry_the_same_fields(): void
    {
        $this->payment($this->subscription('2027-01-17 10:00:00'), 'bank_transfer', [
            'plan_name' => 'Pro', 'billing_cycle' => 'monthly', 'payment_method' => 'cash',
        ]);

        $row = $this->actingAs($this->superAdmin)->getJson("/api/v1/admin/stores/{$this->store->id}")
            ->assertOk()->json('recent_transactions.0');

        $this->assertSame(['monthly', 'cash', '2027-01-17'], [$row['billing_cycle'], $row['payment_method'], $row['period_end']]);
    }
}
