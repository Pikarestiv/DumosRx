<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\PaymentTransaction;
use App\Models\ReferralCreditTransaction;
use App\Models\Role;
use App\Models\Subscription;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Admin\AdminPlanScheduleService;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Validation\ValidationException;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class AdminActivatePlanRebateTest extends TestCase
{
    use BuildsPlanScheduleFixtures;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPlanScheduleFixtures();
    }

    private function activateStore(string $storeId, array $body = [], ?User $as = null)
    {
        return $this->actingAs($as ?? $this->superAdmin)->postJson("/api/v1/admin/stores/{$storeId}/activate-plan", array_merge([
            'plan' => 'enterprise',
            'billing_cycle' => 'monthly',
            'amount' => 50000,
        ], $body));
    }

    private function platformUser(string $role): User
    {
        $this->seed(RolesAndPermissionsSeeder::class);
        $user = User::create([
            'first_name' => ucfirst($role),
            'last_name' => 'Caller',
            'email' => "{$role}-".uniqid().'@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => $role,
        ]);
        $user->forceFill(['role_id' => Role::where('slug', $role)->value('id')])->save();

        return $user;
    }

    public function test_immediate_store_activation_records_the_rebate_beside_the_cash_paid(): void
    {
        [$owner, $store] = $this->makeStoreOwner();

        $this->activateStore($store->id, ['rebate_amount' => 30000, 'rebate_reason' => 'Referral rebate'])->assertOk();

        $txn = PaymentTransaction::sole();
        $this->assertSame('active', $txn->subscription->status);
        $this->assertSame($owner->id, $txn->subscription->user_id);
        $this->assertSame('50000.00', $txn->amount);
        $this->assertSame('30000.00', $txn->rebate_amount);
        $this->assertSame('Referral rebate', $txn->rebate_reason);

        $log = ActivityLog::where('action', 'ACTIVATE_PAID_PLAN')->sole();
        $this->assertStringContainsString('rebate ₦30,000 (Referral rebate)', $log->description);
    }

    public function test_user_activation_records_the_rebate_too(): void
    {
        [$owner] = $this->makeStoreOwner();

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$owner->id}/activate-plan", [
            'plan' => 'pro', 'billing_cycle' => 'yearly', 'amount' => 70000,
            'rebate_amount' => 12500.5, 'rebate_reason' => 'Loyalty discount',
        ])->assertOk();

        $txn = PaymentTransaction::sole();
        $this->assertSame('12500.50', $txn->rebate_amount);
        $this->assertSame('Loyalty discount', $txn->rebate_reason);
        $this->assertStringContainsString('rebate ₦12,500.50 (Loyalty discount)', ActivityLog::where('action', 'ACTIVATE_PAID_PLAN')->sole()->description);
        $this->assertSame('₦12,500.50', $this->actingAs($owner)->getJson('/api/v1/subscription/billing-history')->json('transactions.0.rebate'));
        $this->assertSame('₦70,000', $this->actingAs($owner)->getJson('/api/v1/subscription/billing-history')->json('transactions.0.amount'));
    }

    public function test_the_largest_rebate_the_column_holds_is_accepted(): void
    {
        [, $store] = $this->makeStoreOwner();

        $this->activateStore($store->id, ['rebate_amount' => '9999999999.99', 'rebate_reason' => 'Boundary'])->assertOk();

        $this->assertSame('9999999999.99', PaymentTransaction::sole()->rebate_amount);
    }

    public function test_a_one_kobo_rebate_is_kept_and_shown_with_kobo(): void
    {
        [, $store] = $this->makeStoreOwner();

        $this->activateStore($store->id, ['rebate_amount' => 0.01, 'rebate_reason' => 'Rounding'])->assertOk();

        $this->assertSame('0.01', PaymentTransaction::sole()->rebate_amount);
        $this->assertStringContainsString('rebate ₦0.01 (Rounding)', ActivityLog::where('action', 'ACTIVATE_PAID_PLAN')->sole()->description);
    }

    public function test_a_scheduled_plan_gets_its_rebate_on_the_payment_written_at_queue_time(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $trialEnd = now()->addDays(5);
        $this->subscribe($owner, ['is_trial' => true, 'plan_name' => 'enterprise', 'end_date' => $trialEnd]);

        $this->activateStore($store->id, [
            'start' => 'after_current', 'rebate_amount' => 30000, 'rebate_reason' => 'Referral rebate',
        ])->assertOk();

        $queued = Subscription::where('user_id', $owner->id)->where('status', Subscription::SCHEDULED)->sole();
        $this->assertTrue($queued->start_date->equalTo($trialEnd));
        $txn = PaymentTransaction::sole();
        $this->assertSame($queued->id, $txn->subscription_id);
        $this->assertTrue($txn->created_at->equalTo(now()));
        $this->assertSame('50000.00', $txn->amount);
        $this->assertSame('30000.00', $txn->rebate_amount);
        $this->assertSame('Referral rebate', $txn->rebate_reason);
        $this->assertStringContainsString('rebate ₦30,000 (Referral rebate), scheduled to start', ActivityLog::where('action', 'ACTIVATE_PAID_PLAN')->sole()->description);

        $ownerRow = $this->actingAs($owner)->getJson('/api/v1/subscription/billing-history')->json('transactions.0');
        $this->assertSame(['₦50,000', '₦30,000', 'Referral rebate'], [$ownerRow['amount'], $ownerRow['rebate'], $ownerRow['rebate_reason']]);
    }

    public function test_omitting_the_rebate_keeps_the_old_contract_and_stores_null(): void
    {
        [, $store] = $this->makeStoreOwner();

        $this->activateStore($store->id, ['reference' => 'GTB-9'])->assertOk();

        $txn = PaymentTransaction::sole();
        $this->assertNull($txn->rebate_amount);
        $this->assertNull($txn->rebate_reason);
        $this->assertStringNotContainsString('rebate', ActivityLog::where('action', 'ACTIVATE_PAID_PLAN')->sole()->description);
    }

    public function test_a_zero_rebate_with_an_empty_reason_is_stored_as_no_rebate(): void
    {
        [, $store] = $this->makeStoreOwner();

        $this->activateStore($store->id, ['rebate_amount' => 0, 'rebate_reason' => '   '])->assertOk();

        $txn = PaymentTransaction::sole();
        $this->assertNull($txn->rebate_amount);
        $this->assertNull($txn->rebate_reason);
    }

    public static function invalidRebates(): array
    {
        return [
            'negative rebate' => [['rebate_amount' => -1, 'rebate_reason' => 'Oops'], 'rebate_amount'],
            'non-numeric rebate' => [['rebate_amount' => 'abc', 'rebate_reason' => 'Oops'], 'rebate_amount'],
            'rebate without a reason' => [['rebate_amount' => 30000], 'rebate_reason'],
            'rebate with a blank reason' => [['rebate_amount' => 30000, 'rebate_reason' => '  '], 'rebate_reason'],
            'reason without a rebate' => [['rebate_reason' => 'Referral rebate'], 'rebate_reason'],
            'reason with a zero rebate' => [['rebate_amount' => 0, 'rebate_reason' => 'Referral rebate'], 'rebate_reason'],
            'reason over 120 characters' => [['rebate_amount' => 100, 'rebate_reason' => str_repeat('a', 121)], 'rebate_reason'],
            'non-string reason' => [['rebate_amount' => 100, 'rebate_reason' => ['a']], 'rebate_reason'],
            'a tenth of a kobo' => [['rebate_amount' => 0.001, 'rebate_reason' => 'Rounding'], 'rebate_amount'],
            'half a kobo' => [['rebate_amount' => 0.005, 'rebate_reason' => 'Rounding'], 'rebate_amount'],
            'three decimal places' => [['rebate_amount' => '12500.505', 'rebate_reason' => 'Rounding'], 'rebate_amount'],
            'exponent notation' => [['rebate_amount' => '1e3', 'rebate_reason' => 'Exponent'], 'rebate_amount'],
            'one kobo over the column maximum' => [['rebate_amount' => '10000000000.00', 'rebate_reason' => 'Too big'], 'rebate_amount'],
            'reason of only a non-breaking space' => [['rebate_amount' => 100, 'rebate_reason' => "\u{00A0}"], 'rebate_reason'],
            'reason of only a byte-order mark and em space' => [['rebate_amount' => 100, 'rebate_reason' => "\u{FEFF}\u{2003}"], 'rebate_reason'],
        ];
    }

    #[DataProvider('invalidRebates')]
    public function test_invalid_rebates_are_rejected_without_activating_anything(array $body, string $field): void
    {
        [$owner, $store] = $this->makeStoreOwner();

        $this->activateStore($store->id, $body)->assertStatus(422)->assertJsonValidationErrors([$field]);

        $this->assertSame(0, Subscription::where('user_id', $owner->id)->count());
        $this->assertSame(0, PaymentTransaction::count());
    }

    public function test_normalizing_a_rebate_trims_unicode_spaces_like_the_dialog_does(): void
    {
        $service = app(AdminPlanScheduleService::class);

        $this->assertSame(
            ['rebate_amount' => 100.0, 'rebate_reason' => 'Referral rebate'],
            $service->normalizeRebate(['rebate_amount' => '100', 'rebate_reason' => "\u{FEFF}\u{00A0}Referral rebate\u{2003}"]),
        );

        $this->expectException(ValidationException::class);
        $service->normalizeRebate(['rebate_amount' => '100', 'rebate_reason' => "\u{00A0}\u{FEFF}"]);
    }

    public function test_billing_history_shows_the_rebate_and_tolerates_legacy_rows(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $legacy = $this->subscribe($owner, ['end_date' => now()->addDays(3)]);
        PaymentTransaction::create([
            'subscription_id' => $legacy->id, 'provider' => 'paystack', 'provider_reference' => 'OLD-1',
            'amount' => 8000, 'currency' => 'NGN', 'status' => 'success', 'metadata' => ['plan_name' => 'Pro'],
        ]);
        $this->travel(1)->minutes();
        $this->activateStore($store->id, ['reference' => 'GTB-2', 'rebate_amount' => 30000, 'rebate_reason' => 'Referral rebate'])->assertOk();

        $rows = $this->actingAs($this->superAdmin)->getJson("/api/v1/admin/stores/{$store->id}/billing-history")
            ->assertOk()->json('transactions');

        $this->assertSame(['GTB-2', 'OLD-1'], array_column($rows, 'reference'));
        $this->assertSame('₦50,000', $rows[0]['amount']);
        $this->assertSame('₦30,000', $rows[0]['rebate']);
        $this->assertSame('Referral rebate', $rows[0]['rebate_reason']);
        $this->assertSame('₦8,000', $rows[1]['amount']);
        $this->assertNull($rows[1]['rebate']);
        $this->assertNull($rows[1]['rebate_reason']);

        $ownerRows = $this->actingAs($owner)->getJson('/api/v1/subscription/billing-history')->assertOk()->json('transactions');
        $this->assertSame('₦30,000', $ownerRows[0]['rebate']);
        $this->assertSame('Referral rebate', $ownerRows[0]['rebate_reason']);
        $this->assertNull($ownerRows[1]['rebate']);
    }

    public function test_the_referral_reward_and_revenue_totals_count_cash_paid_only(): void
    {
        SystemConfig::setVal('referral_program', ['enabled' => true, 'reward_percentage' => 10, 'reward_trigger' => 'recurring', 'allow_full_credit_payment' => true]);
        [$owner, $store] = $this->makeStoreOwner();
        $referrer = User::create([
            'first_name' => 'Ada', 'last_name' => 'Referrer', 'email' => 'ada-ref@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
        $owner->forceFill(['referred_by_id' => $referrer->id])->save();

        $this->activateStore($store->id, [
            'rebate_amount' => 30000, 'rebate_reason' => 'Referral rebate', 'award_referral_reward' => true,
        ])->assertOk();

        $this->assertEquals(5000, ReferralCreditTransaction::where('user_id', $referrer->id)->sole()->amount);
        $this->assertEquals(5000, (float) $referrer->fresh()->referral_credits);

        $revenue = $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/marketing/revenue')->assertOk();
        $this->assertEquals(50000, $revenue->json('total_revenue'));
        $this->assertEquals(50000, $revenue->json('manual_revenue'));
        $this->assertEquals(50000, $revenue->json('transactions.data.0.amount'));
    }

    public function test_a_platform_admin_with_grant_trials_can_record_a_rebate(): void
    {
        [, $store] = $this->makeStoreOwner();

        $this->activateStore($store->id, ['rebate_amount' => 1000, 'rebate_reason' => 'Partner discount'], $this->platformUser('platform_admin'))
            ->assertOk();

        $this->assertSame('1000.00', PaymentTransaction::sole()->rebate_amount);
    }

    public function test_callers_without_grant_trials_cannot_record_a_rebate(): void
    {
        [$owner, $store] = $this->makeStoreOwner();

        $this->activateStore($store->id, ['rebate_amount' => 1000, 'rebate_reason' => 'Agent discount'], $this->platformUser('agent'))
            ->assertStatus(403);
        $this->activateStore($store->id, ['rebate_amount' => 1000, 'rebate_reason' => 'Self discount'], $owner)
            ->assertStatus(403);

        $this->assertSame(0, PaymentTransaction::count());
    }
}
