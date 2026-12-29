<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\PaymentTransaction;
use App\Models\Store;
use App\Models\Subscription;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminPlanExtensionTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-24 10:00:00', 'UTC'));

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

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function store(string $currency = 'NGN'): Store
    {
        $owner = User::create([
            'first_name' => 'Ifeanyi', 'last_name' => 'Zobia', 'email' => 'owner-'.Str::random(6).'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);

        return Store::create([
            'user_id' => $owner->id, 'name' => 'Zobia Pharmacy', 'device_id' => 'DEV-'.Str::random(6), 'currency' => $currency,
        ]);
    }

    private function subscribe(Store $store, string $plan, string $endsAt, bool $trial = false): Subscription
    {
        return Subscription::create([
            'user_id' => $store->user_id, 'plan_name' => $plan, 'start_date' => now()->subMonth(),
            'end_date' => Carbon::parse($endsAt, 'UTC'), 'status' => 'active', 'is_trial' => $trial,
            'license_key' => 'DRX-'.Str::random(12),
        ]);
    }

    private function activate(Store $store, array $body)
    {
        return $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/stores/{$store->id}/activate-plan", $body + [
            'plan' => 'pro', 'billing_cycle' => 'monthly', 'amount' => 8000,
        ]);
    }

    private function activeSubscription(Store $store): Subscription
    {
        $active = Subscription::where('user_id', $store->user_id)->where('status', 'active')->get();
        $this->assertCount(1, $active);

        return $active->first();
    }

    #[Test]
    public function paying_a_month_before_the_paid_to_date_extends_from_that_date(): void
    {
        $store = $this->store();
        $old = $this->subscribe($store, 'pro', '2027-01-17 09:00:00');

        $this->activate($store, ['payment_method' => 'transfer'])->assertOk();

        $current = $this->activeSubscription($store);
        $this->assertSame('pro', $current->plan_name);
        $this->assertSame('2027-02-17 09:00:00', $current->end_date->utc()->toDateTimeString());
        $this->assertSame('2026-12-24 10:00:00', $current->start_date->utc()->toDateTimeString());
        $this->assertSame('expired', $old->fresh()->status);
    }

    #[Test]
    public function switching_plan_mid_period_carries_the_paid_days_to_the_new_plan(): void
    {
        $store = $this->store();
        $this->subscribe($store, 'pro', '2027-01-17 09:00:00');

        $this->activate($store, ['plan' => 'enterprise', 'billing_cycle' => 'yearly', 'amount' => 150000])->assertOk();

        $current = $this->activeSubscription($store);
        $this->assertSame('enterprise', $current->plan_name);
        $this->assertSame('2028-01-17 09:00:00', $current->end_date->utc()->toDateTimeString());
    }

    #[Test]
    public function a_lapsed_plan_runs_from_now(): void
    {
        $store = $this->store();
        $this->subscribe($store, 'pro', '2026-12-01 09:00:00');

        $this->activate($store, [])->assertOk();

        $this->assertSame('2027-01-24 10:00:00', $this->activeSubscription($store)->end_date->utc()->toDateTimeString());
    }

    #[Test]
    public function a_trial_is_not_paid_time_so_the_paid_plan_runs_from_now_and_the_trial_ends(): void
    {
        $store = $this->store();
        $trial = $this->subscribe($store, 'pro', '2027-02-10 09:00:00', true);

        $this->activate($store, ['plan' => 'starter', 'amount' => 3000])->assertOk();

        $current = $this->activeSubscription($store);
        $this->assertFalse($current->is_trial);
        $this->assertSame('starter', $current->plan_name);
        $this->assertSame('2027-01-24 10:00:00', $current->end_date->utc()->toDateTimeString());
        $this->assertSame('expired', $trial->fresh()->status);
    }

    #[Test]
    public function the_month_end_does_not_overflow_into_the_next_month(): void
    {
        $store = $this->store();
        $this->subscribe($store, 'pro', '2027-01-31 09:00:00');

        $this->activate($store, [])->assertOk();

        $this->assertSame('2027-02-28 09:00:00', $this->activeSubscription($store)->end_date->utc()->toDateTimeString());
    }

    #[Test]
    public function the_user_endpoint_renews_a_yearly_plan_early_instead_of_refusing(): void
    {
        $store = $this->store();
        $this->subscribe($store, 'enterprise', '2027-01-17 09:00:00');

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$store->user_id}/activate-plan", [
            'plan' => 'enterprise', 'billing_cycle' => 'yearly', 'amount' => 150000, 'payment_method' => 'cash',
        ])->assertOk();

        $current = $this->activeSubscription($store);
        $this->assertSame('2028-01-17 09:00:00', $current->end_date->utc()->toDateTimeString());
        $payment = PaymentTransaction::where('subscription_id', $current->id)->sole();
        $this->assertSame('cash', $payment->metadata['payment_method']);
    }

    #[Test]
    public function the_payment_records_how_they_paid_in_the_stores_currency_and_the_audit_row_names_the_new_end(): void
    {
        $store = $this->store('XAF');
        $this->subscribe($store, 'pro', '2027-01-17 09:00:00');

        $this->activate($store, ['amount' => 25000, 'payment_method' => 'mobile_money', 'reference' => 'MOMO-77'])->assertOk();

        $current = $this->activeSubscription($store);
        $payment = PaymentTransaction::where('subscription_id', $current->id)->sole();
        $this->assertSame('XAF', $payment->currency);
        $this->assertEquals(25000, $payment->amount);
        $this->assertSame('mobile_money', $payment->metadata['payment_method']);
        $this->assertSame('bank_transfer', $payment->provider);
        $this->assertSame('MOMO-77', $payment->provider_reference);

        $log = ActivityLog::where('action', 'ACTIVATE_PAID_PLAN')->sole();
        $this->assertSame($this->superAdmin->id, $log->user_id);
        $this->assertStringContainsString('via mobile money', $log->description);
        $this->assertStringContainsString('until 17/02/2027', $log->description);
    }

    #[Test]
    public function an_old_admin_bundle_without_a_payment_method_still_activates(): void
    {
        $store = $this->store();

        $this->activate($store, [])->assertOk();

        $payment = PaymentTransaction::sole();
        $this->assertArrayNotHasKey('payment_method', $payment->metadata);
        $this->assertStringContainsString('via bank transfer', ActivityLog::where('action', 'ACTIVATE_PAID_PLAN')->sole()->description);
    }

    #[Test]
    public function an_unknown_payment_method_is_rejected_and_nothing_changes(): void
    {
        $store = $this->store();
        $old = $this->subscribe($store, 'pro', '2027-01-17 09:00:00');

        $this->activate($store, ['payment_method' => 'cheque'])->assertStatus(422);

        $this->assertSame('active', $old->fresh()->status);
        $this->assertSame(0, PaymentTransaction::count());
    }

    #[Test]
    public function granting_a_trial_still_refuses_to_cut_short_a_longer_paid_plan(): void
    {
        $store = $this->store();
        $paid = $this->subscribe($store, 'pro', '2027-01-17 09:00:00');

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/stores/{$store->id}/grant-trial", [
            'plan' => 'enterprise', 'duration' => '14 days',
        ])->assertStatus(500);

        $this->assertSame('active', $paid->fresh()->status);
        $this->assertSame($paid->id, $this->activeSubscription($store)->id);
    }

    #[Test]
    public function granting_a_trial_to_a_store_without_a_plan_starts_it_today(): void
    {
        $store = $this->store();

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/stores/{$store->id}/grant-trial", [
            'plan' => 'pro', 'duration' => '14 days',
        ])->assertOk();

        $trial = $this->activeSubscription($store);
        $this->assertTrue($trial->is_trial);
        $this->assertSame('2027-01-07', $trial->end_date->utc()->toDateString());
        $this->assertSame(1, ActivityLog::where('action', 'GRANT_FREE_TRIAL')->count());
    }

    #[Test]
    public function store_details_give_the_change_plan_dialog_the_paid_to_date_and_the_owners_store_count(): void
    {
        $store = $this->store();
        Store::create(['user_id' => $store->user_id, 'name' => 'Zobia Nnewi', 'device_id' => 'DEV-'.Str::random(6)]);
        $this->subscribe($store, 'pro', '2027-01-17 09:00:00');

        $detail = $this->actingAs($this->superAdmin)->getJson("/api/v1/admin/stores/{$store->id}")->assertOk();

        $detail->assertJsonPath('owner_store_count', 2);
        $detail->assertJsonPath('plan_summary.name', 'pro');
        $detail->assertJsonPath('plan_summary.state', 'active');
        $detail->assertJsonPath('plan_summary.is_trial', false);
        $this->assertSame('2027-01-17 09:00:00', Carbon::parse($detail->json('plan_summary.ends_at'))->utc()->toDateTimeString());
    }

    #[Test]
    public function a_second_payment_recorded_right_after_the_first_extends_from_the_first_ones_end(): void
    {
        $store = $this->store();
        $this->subscribe($store, 'pro', '2027-01-17 09:00:00');

        $this->activate($store, ['reference' => 'TAB-1'])->assertOk();
        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$store->user_id}/activate-plan", [
            'plan' => 'pro', 'billing_cycle' => 'monthly', 'amount' => 8000, 'reference' => 'TAB-2',
        ])->assertOk();

        $this->assertSame('2027-03-17 09:00:00', $this->activeSubscription($store)->end_date->utc()->toDateTimeString());
        $this->assertSame(2, PaymentTransaction::count());
    }

    #[Test]
    public function a_zero_or_column_overflowing_amount_is_refused_on_both_endpoints_and_nothing_is_recorded(): void
    {
        $store = $this->store();

        foreach ([0, -1, 10000000000] as $amount) {
            $this->activate($store, ['amount' => $amount])->assertStatus(422)->assertJsonValidationErrors('amount');
            $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$store->user_id}/activate-plan", [
                'plan' => 'pro', 'billing_cycle' => 'monthly', 'amount' => $amount,
            ])->assertStatus(422)->assertJsonValidationErrors('amount');
        }

        $this->assertSame(0, PaymentTransaction::count());
        $this->assertSame(0, Subscription::count());
    }

    #[Test]
    public function store_details_give_the_paid_to_date_the_server_extends_from_even_with_overlapping_paid_rows(): void
    {
        $store = $this->store();
        $this->subscribe($store, 'pro', '2027-03-01 09:00:00');
        $this->travel(1)->seconds();
        $this->subscribe($store, 'pro', '2027-01-17 09:00:00');

        $detail = $this->actingAs($this->superAdmin)->getJson("/api/v1/admin/stores/{$store->id}")->assertOk();

        $this->assertSame('2027-03-01 09:00:00', Carbon::parse($detail->json('plan_summary.paid_to'))->utc()->toDateTimeString());
    }
}
