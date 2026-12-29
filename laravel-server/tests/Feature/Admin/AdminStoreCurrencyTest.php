<?php

namespace Tests\Feature\Admin;

use App\Models\PaymentTransaction;
use App\Models\Store;
use App\Models\Subscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreCurrencyTest extends TestCase
{
    use RefreshDatabase;

    protected User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->superAdmin = User::create([
            'first_name' => 'Super', 'last_name' => 'Admin', 'email' => 'super@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'super_admin',
        ]);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function storeIn(string $currency, string $name): Store
    {
        $owner = User::create([
            'first_name' => 'Owner', 'last_name' => $name, 'email' => Str::slug($name).'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);

        return Store::create([
            'user_id' => $owner->id, 'name' => $name, 'device_id' => 'DEV-'.Str::random(6), 'currency' => $currency,
        ]);
    }

    private function sellFor(Store $store, float $total): void
    {
        DB::table('sales')->insert([
            'id' => (string) Str::uuid(), 'store_id' => $store->id, 'total_amount' => $total, 'transaction_number' => 'TXN-'.Str::random(8),
            'subtotal' => $total, 'amount_paid' => $total, 'payment_method' => 'cash', 'cashier_id' => $store->user_id,
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    #[Test]
    public function store_list_and_detail_revenue_use_each_stores_own_currency(): void
    {
        $douala = $this->storeIn('XAF', 'Douala Hardware');
        $lagos = $this->storeIn('NGN', 'Lagos Pharmacy');
        $this->sellFor($douala, 125000);
        $this->sellFor($lagos, 4500);

        $rows = collect($this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores')->assertOk()->json('data'))->keyBy('id');

        $this->assertSame('XAF 125,000', $rows[$douala->id]['revenue']);
        $this->assertSame('₦4,500', $rows[$lagos->id]['revenue']);
        $this->assertSame('XAF', $rows[$douala->id]['currency']);

        $this->assertSame('XAF 125,000', $this->getJson("/api/v1/admin/stores/{$douala->id}")->assertOk()->json('revenue'));
    }

    #[Test]
    public function activating_a_plan_on_a_store_records_the_stores_currency(): void
    {
        $store = $this->storeIn('XAF', 'Douala Hardware');

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/stores/{$store->id}/activate-plan", [
            'plan' => 'pro', 'billing_cycle' => 'monthly', 'amount' => 15000,
        ])->assertOk();

        $subscription = Subscription::where('user_id', $store->user_id)->firstOrFail();
        $this->assertSame('XAF', PaymentTransaction::where('subscription_id', $subscription->id)->value('currency'));
    }

    #[Test]
    public function activating_a_plan_on_an_owner_records_their_stores_currency_and_naira_without_a_store(): void
    {
        $store = $this->storeIn('XAF', 'Douala Hardware');
        $storeless = User::create([
            'first_name' => 'No', 'last_name' => 'Store', 'email' => 'nostore@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);

        foreach ([$store->user_id, $storeless->id] as $userId) {
            $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$userId}/activate-plan", [
                'plan' => 'pro', 'billing_cycle' => 'monthly', 'amount' => 15000,
            ])->assertOk();
        }

        $currencyFor = fn (string $userId) => PaymentTransaction::where(
            'subscription_id', Subscription::where('user_id', $userId)->value('id')
        )->value('currency');

        $this->assertSame('XAF', $currencyFor($store->user_id));
        $this->assertSame('NGN', $currencyFor($storeless->id));
    }

    #[Test]
    public function billing_history_formats_each_payment_in_its_own_recorded_currency(): void
    {
        $store = $this->storeIn('XAF', 'Douala Hardware');
        $subscription = Subscription::create([
            'user_id' => $store->user_id, 'plan_name' => 'pro', 'start_date' => now(), 'end_date' => now()->addMonth(),
            'status' => 'active', 'is_trial' => false, 'license_key' => 'DRX-TEST',
        ]);
        foreach ([['XAF', 15000, 'A'], ['NGN', 8000, 'B']] as [$currency, $amount, $ref]) {
            PaymentTransaction::create([
                'subscription_id' => $subscription->id, 'provider' => 'bank_transfer', 'provider_reference' => $ref,
                'amount' => $amount, 'currency' => $currency, 'status' => 'success', 'metadata' => [],
            ]);
        }

        $amounts = collect($this->actingAs($this->superAdmin)->getJson("/api/v1/admin/stores/{$store->id}/billing-history")
            ->assertOk()->json('transactions'))->pluck('amount', 'reference');

        $this->assertSame('XAF 15,000', $amounts['A']);
        $this->assertSame('₦8,000', $amounts['B']);
    }

    #[Test]
    public function the_users_list_carries_each_owners_store_currency(): void
    {
        $store = $this->storeIn('XAF', 'Douala Hardware');

        $row = collect($this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users?account_type=owners')->assertOk()->json('data'))
            ->firstWhere('id', $store->user_id);

        $this->assertSame('XAF', $row['currency']);
    }

    #[Test]
    public function the_subscription_worklist_row_carries_the_owners_store_currency(): void
    {
        $store = $this->storeIn('XAF', 'Douala Hardware');
        Subscription::create([
            'user_id' => $store->user_id, 'plan_name' => 'pro', 'start_date' => now()->subMonth(), 'end_date' => now()->addDays(3),
            'status' => 'active', 'is_trial' => false, 'license_key' => 'DRX-TEST',
        ]);

        $row = collect($this->actingAs($this->superAdmin)->getJson('/api/v1/admin/subscriptions/expiring?days=7')->assertOk()->json('data'))
            ->firstWhere('user_id', $store->user_id);

        $this->assertSame('XAF', $row['store_currency']);
    }
}
