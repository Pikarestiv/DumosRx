<?php

namespace Tests\Feature;

use App\Models\PaymentTransaction;
use App\Models\ReferralCreditTransaction;
use App\Models\Role;
use App\Models\Store;
use App\Models\Subscription;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Payment\PaymentService;
use App\Services\Referral\ReferralRewardService;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ReferralRewardTest extends TestCase
{
    use RefreshDatabase;

    protected User $superAdmin;

    protected User $referrer;

    protected User $referred;

    protected Store $store;

    protected function setUp(): void
    {
        parent::setUp();

        $this->superAdmin = $this->makeUser('super_admin', 'super');
        $this->referrer = $this->makeUser('store_owner', 'ada');
        $this->referred = $this->makeUser('store_owner', 'bola', $this->referrer->id);
        $this->store = Store::create(['user_id' => $this->referred->id, 'name' => 'Bola Pharmacy', 'device_id' => 'TEST-BOLA']);

        $this->setProgram(['enabled' => true, 'reward_percentage' => 10, 'reward_trigger' => 'recurring']);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function makeUser(string $role, string $handle, ?string $referredById = null): User
    {
        $user = User::create([
            'first_name' => ucfirst($handle),
            'last_name' => 'Test',
            'email' => "{$handle}@dumosrx.com",
            'password' => bcrypt('password'),
            'role' => $role,
        ]);
        $user->forceFill(['referred_by_id' => $referredById])->save();

        return $user;
    }

    private function setProgram(array $config): void
    {
        SystemConfig::setVal('referral_program', $config + ['allow_full_credit_payment' => true]);
    }

    private function activateForUser(array $overrides = [])
    {
        return $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$this->referred->id}/activate-plan", $overrides + [
            'plan' => 'pro',
            'billing_cycle' => 'monthly',
            'amount' => 8000,
            'reference' => 'GTB-REF-1',
        ]);
    }

    private function rewardRows()
    {
        return ReferralCreditTransaction::where('user_id', $this->referrer->id)->get();
    }

    public function test_checkout_activation_awards_the_referrer_the_configured_percentage(): void
    {
        PaymentTransaction::create([
            'provider' => 'paystack',
            'provider_reference' => 'REF-CHECKOUT',
            'amount' => 8000,
            'currency' => 'NGN',
            'status' => 'pending',
            'metadata' => ['plan_name' => 'pro', 'user_id' => $this->referred->id, 'interval' => 'monthly'],
        ]);
        $this->mock(PaymentService::class, function ($mock) {
            $mock->shouldReceive('verifyTransaction')->once()
                ->andReturn(['success' => true, 'amount' => 8000, 'currency' => 'NGN', 'data' => []]);
        });

        $this->actingAs($this->referred)->postJson('/api/v1/subscription/verify', ['reference' => 'REF-CHECKOUT'])
            ->assertStatus(200);

        $rows = $this->rewardRows();
        $this->assertCount(1, $rows);
        $this->assertSame('earned', $rows[0]->type);
        $this->assertEquals(800, $rows[0]->amount);
        $this->assertSame($this->referred->id, $rows[0]->referred_user_id);
        $this->assertSame(Subscription::where('user_id', $this->referred->id)->value('id'), $rows[0]->subscription_id);
        $this->assertSame('Referral reward from Bola Test subscribing to pro', $rows[0]->description);
        $this->assertEquals(800, (float) $this->referrer->fresh()->referral_credits);
    }

    public function test_manual_activation_without_the_flag_awards_nothing(): void
    {
        $this->activateForUser()->assertStatus(200);

        $this->assertCount(0, $this->rewardRows());
        $this->assertEquals(0, (float) $this->referrer->fresh()->referral_credits);
    }

    public function test_manual_user_activation_with_the_flag_awards_the_standard_reward_once(): void
    {
        $this->activateForUser(['award_referral_reward' => true])->assertStatus(200);

        $rows = $this->rewardRows();
        $this->assertCount(1, $rows);
        $this->assertEquals(800, $rows[0]->amount);
        $this->assertSame($this->referred->id, $rows[0]->referred_user_id);
        $this->assertSame(Subscription::where('user_id', $this->referred->id)->value('id'), $rows[0]->subscription_id);
        $this->assertEquals(800, (float) $this->referrer->fresh()->referral_credits);
    }

    public function test_manual_store_activation_with_the_flag_awards_the_store_owners_referrer(): void
    {
        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/stores/{$this->store->id}/activate-plan", [
            'plan' => 'pro',
            'billing_cycle' => 'yearly',
            'amount' => 80000,
            'award_referral_reward' => true,
        ])->assertStatus(200);

        $this->assertEquals(8000, (float) $this->referrer->fresh()->referral_credits);
        $this->assertCount(1, $this->rewardRows());
    }

    public function test_awarding_the_same_subscription_twice_does_not_double_award(): void
    {
        $this->activateForUser(['award_referral_reward' => true])->assertStatus(200);
        $subscription = Subscription::where('user_id', $this->referred->id)->firstOrFail();

        $second = app(ReferralRewardService::class)->award($this->referred, $subscription, 8000, 'Pro');

        $this->assertNull($second);
        $this->assertCount(1, $this->rewardRows());
        $this->assertEquals(800, (float) $this->referrer->fresh()->referral_credits);
    }

    public function test_a_trial_subscription_never_earns(): void
    {
        $trial = Subscription::create([
            'user_id' => $this->referred->id, 'plan_name' => 'pro', 'start_date' => now(),
            'end_date' => now()->addDays(14), 'status' => 'active', 'is_trial' => true, 'license_key' => 'DRX-TRIAL-X',
        ]);

        $this->assertNull(app(ReferralRewardService::class)->award($this->referred, $trial, 8000, 'Pro'));
        $this->assertCount(0, $this->rewardRows());
    }

    public function test_an_account_with_no_referrer_awards_nothing_even_with_the_flag(): void
    {
        $this->referred->forceFill(['referred_by_id' => null])->save();

        $this->activateForUser(['award_referral_reward' => true])->assertStatus(200);

        $this->assertSame(0, ReferralCreditTransaction::count());
    }

    public function test_a_disabled_program_awards_nothing_even_with_the_flag(): void
    {
        $this->setProgram(['enabled' => false, 'reward_percentage' => 10, 'reward_trigger' => 'recurring']);

        $this->activateForUser(['award_referral_reward' => true])->assertStatus(200);

        $this->assertCount(0, $this->rewardRows());
    }

    public function test_first_trigger_skips_a_second_paid_subscription(): void
    {
        $this->setProgram(['enabled' => true, 'reward_percentage' => 10, 'reward_trigger' => 'first']);
        Subscription::create([
            'user_id' => $this->referred->id, 'plan_name' => 'pro', 'start_date' => now()->subMonths(2),
            'end_date' => now()->subMonth(), 'status' => 'expired', 'is_trial' => false, 'license_key' => 'DRX-OLD',
        ]);

        $this->activateForUser(['award_referral_reward' => true])->assertStatus(200);

        $this->assertCount(0, $this->rewardRows());
    }

    public function test_a_non_super_admin_cannot_award_a_referral_reward_on_manual_activation(): void
    {
        $this->seed(RolesAndPermissionsSeeder::class);
        $platformAdmin = $this->makeUser('platform_admin', 'partner');
        $platformAdmin->forceFill(['role_id' => Role::where('slug', 'platform_admin')->value('id')])->save();

        $this->actingAs($platformAdmin)->postJson("/api/v1/admin/users/{$this->referred->id}/activate-plan", [
            'plan' => 'pro', 'billing_cycle' => 'monthly', 'amount' => 8000, 'award_referral_reward' => true,
        ])->assertStatus(403);

        $this->assertSame(0, Subscription::where('user_id', $this->referred->id)->count());
        $this->assertCount(0, $this->rewardRows());
    }

    public function test_preview_reports_the_referrer_and_percentage_for_an_eligible_account(): void
    {
        $this->actingAs($this->superAdmin)->getJson("/api/v1/admin/stores/{$this->store->id}/referral-reward-preview")
            ->assertStatus(200)
            ->assertExactJson([
                'eligible' => true,
                'reason' => null,
                'referrer_name' => 'Ada Test',
                'reward_percentage' => 10,
            ]);
    }

    public function test_preview_explains_why_an_account_is_not_eligible(): void
    {
        $this->referred->forceFill(['referred_by_id' => null])->save();
        $this->actingAs($this->superAdmin)->getJson("/api/v1/admin/users/{$this->referred->id}/referral-reward-preview")
            ->assertStatus(200)
            ->assertJsonPath('eligible', false)
            ->assertJsonPath('reason', 'This account has no referrer.');

        $this->referred->forceFill(['referred_by_id' => $this->referrer->id])->save();
        $this->setProgram(['enabled' => true, 'reward_percentage' => 10, 'reward_trigger' => 'first']);
        Subscription::create([
            'user_id' => $this->referred->id, 'plan_name' => 'pro', 'start_date' => now(),
            'end_date' => now()->addMonth(), 'status' => 'active', 'is_trial' => false, 'license_key' => 'DRX-PAID',
        ]);
        $this->actingAs($this->superAdmin)->getJson("/api/v1/admin/users/{$this->referred->id}/referral-reward-preview")
            ->assertJsonPath('eligible', false)
            ->assertJsonPath('reason', 'The reward is only paid on the first paid subscription, and this account already has one.');
    }

    public function test_preview_tells_a_non_super_admin_they_cannot_award(): void
    {
        $this->seed(RolesAndPermissionsSeeder::class);
        $platformAdmin = $this->makeUser('platform_admin', 'partner');
        $platformAdmin->forceFill(['role_id' => Role::where('slug', 'platform_admin')->value('id')])->save();

        $this->actingAs($platformAdmin)->getJson("/api/v1/admin/users/{$this->referred->id}/referral-reward-preview")
            ->assertStatus(200)
            ->assertJsonPath('eligible', false)
            ->assertJsonPath('reason', 'Only a super admin can award a referral reward.');
    }
}
