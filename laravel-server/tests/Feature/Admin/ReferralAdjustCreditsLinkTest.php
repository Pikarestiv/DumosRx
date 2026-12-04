<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\ReferralCreditTransaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ReferralAdjustCreditsLinkTest extends TestCase
{
    use RefreshDatabase;

    protected User $superAdmin;

    protected User $referrer;

    protected User $referred;

    protected User $stranger;

    protected function setUp(): void
    {
        parent::setUp();

        $this->superAdmin = $this->makeUser('super_admin', 'super');
        $this->referrer = $this->makeUser('store_owner', 'ada');
        $this->referred = $this->makeUser('store_owner', 'bola', $this->referrer->id);
        $this->stranger = $this->makeUser('store_owner', 'chidi');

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

    private function adjust(array $payload)
    {
        return $this->actingAs($this->superAdmin)->postJson('/api/v1/admin/referrals/adjust-credits', $payload + [
            'user_id' => $this->referrer->id,
            'amount' => 800,
            'type' => 'earned',
            'description' => 'Reward for Bola paying by bank transfer',
        ]);
    }

    public function test_a_credit_can_be_linked_to_the_referral_it_rewards_with_a_payment_reference(): void
    {
        $this->adjust(['referred_user_id' => $this->referred->id, 'reference' => 'GTB-778899'])->assertStatus(200);

        $row = ReferralCreditTransaction::where('user_id', $this->referrer->id)->sole();
        $this->assertSame($this->referred->id, $row->referred_user_id);
        $this->assertSame('earned', $row->type);
        $this->assertEquals(800, $row->amount);
        $this->assertSame('[Admin Adjustment] Reward for Bola paying by bank transfer (ref: GTB-778899)', $row->description);
        $this->assertEquals(800, (float) $this->referrer->fresh()->referral_credits);
    }

    public function test_the_adjustment_is_activity_logged_by_the_acting_admin(): void
    {
        $this->adjust(['referred_user_id' => $this->referred->id, 'reference' => 'GTB-778899'])->assertStatus(200);

        $log = ActivityLog::where('action', 'ADJUST_REFERRAL_CREDITS')->sole();
        $this->assertSame($this->superAdmin->id, $log->user_id);
        $this->assertStringContainsString('earned 800', $log->description);
        $this->assertStringContainsString($this->referrer->email, $log->description);
        $this->assertStringContainsString($this->referred->email, $log->description);
        $this->assertStringContainsString('GTB-778899', $log->description);
    }

    public function test_a_credit_cannot_be_linked_to_someone_elses_referral(): void
    {
        $this->adjust(['referred_user_id' => $this->stranger->id])
            ->assertStatus(422)
            ->assertJsonPath('errors.referred_user_id.0', 'That user was not referred by the account being credited.');

        $this->assertSame(0, ReferralCreditTransaction::count());
        $this->assertEquals(0, (float) $this->referrer->fresh()->referral_credits);
    }

    public function test_an_unknown_referred_user_is_rejected(): void
    {
        $this->adjust(['referred_user_id' => '01a00000-0000-7000-8000-000000000000'])->assertStatus(422);

        $this->assertSame(0, ReferralCreditTransaction::count());
    }

    public function test_a_deduction_cannot_be_linked_to_a_referral_but_keeps_its_reference(): void
    {
        $this->referrer->addCredits(1000, 'seed');

        $this->adjust(['type' => 'spent', 'amount' => 300, 'referred_user_id' => $this->referred->id])->assertStatus(422);

        $this->adjust(['type' => 'spent', 'amount' => 300, 'description' => 'Refund clawback', 'reference' => 'RF-1'])->assertStatus(200);
        $this->assertSame('[Admin Adjustment] Refund clawback (ref: RF-1)', ReferralCreditTransaction::where('type', 'spent')->value('description'));
        $this->assertEquals(700, (float) $this->referrer->fresh()->referral_credits);
    }

    public function test_an_unlinked_adjustment_still_works_as_before(): void
    {
        $this->adjust(['type' => 'admin_adjustment', 'description' => 'Goodwill'])->assertStatus(200);

        $row = ReferralCreditTransaction::sole();
        $this->assertNull($row->referred_user_id);
        $this->assertSame('[Admin Adjustment] Goodwill', $row->description);
    }

    public function test_an_over_long_reference_is_rejected(): void
    {
        $this->adjust(['reference' => str_repeat('x', 101)])->assertStatus(422);
    }

    public function test_the_referral_list_can_be_limited_to_one_referrers_referrals_for_the_picker(): void
    {
        $this->makeUser('store_owner', 'eze', $this->stranger->id);

        $response = $this->actingAs($this->superAdmin)
            ->getJson("/api/v1/admin/referrals?referrer_id={$this->referrer->id}&per_page=50")
            ->assertStatus(200);

        $this->assertSame([$this->referred->id], array_column($response->json('data'), 'id'));
        $this->assertSame(50, $response->json('meta.per_page'));
    }

    public function test_the_referral_list_page_size_is_capped_at_fifty(): void
    {
        $this->actingAs($this->superAdmin)->getJson('/api/v1/admin/referrals?per_page=51')->assertStatus(422);
    }
}
