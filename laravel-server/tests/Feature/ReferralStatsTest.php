<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\Subscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class ReferralStatsTest extends TestCase
{
    use RefreshDatabase;

    protected User $upline;

    protected User $me;

    protected function setUp(): void
    {
        parent::setUp();

        $this->upline = $this->makeOwner('ada', 'Ada Pharmacy');
        $this->me = $this->makeOwner('bola', 'Bola Pharmacy', $this->upline->id);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function makeOwner(string $handle, ?string $storeName = null, ?string $referredById = null): User
    {
        $user = User::create([
            'first_name' => ucfirst($handle),
            'last_name' => 'Test',
            'email' => "{$handle}@dumosrx.com",
            'password' => bcrypt('password'),
            'role' => 'store_owner',
        ]);
        $user->forceFill(['referred_by_id' => $referredById])->save();

        if ($storeName) {
            Store::create(['user_id' => $user->id, 'name' => $storeName, 'device_id' => 'TEST-'.$handle]);
        }

        return $user;
    }

    private function subscribe(User $user, bool $trial, string $status = 'active', ?\DateTimeInterface $endDate = null): void
    {
        Subscription::create([
            'user_id' => $user->id, 'plan_name' => 'pro', 'start_date' => now()->subDay(),
            'end_date' => $endDate ?? now()->addMonth(), 'status' => $status, 'is_trial' => $trial,
            'license_key' => 'DRX-'.uniqid(),
        ]);
    }

    private function stats(): array
    {
        return $this->actingAs($this->me)->getJson('/api/v1/subscription/referral-stats')->assertStatus(200)->json();
    }

    private function referralNamed(array $stats, string $name): array
    {
        return collect($stats['referrals'])->firstWhere('name', $name);
    }

    public function test_referred_by_exposes_only_the_uplines_display_name_and_store_name(): void
    {
        $this->assertSame(['name' => 'Ada Test', 'store_name' => 'Ada Pharmacy'], $this->stats()['referred_by']);
    }

    public function test_referred_by_is_null_without_an_upline_and_store_name_null_without_a_store(): void
    {
        $this->me->forceFill(['referred_by_id' => null])->save();
        $this->assertNull($this->stats()['referred_by']);

        $storeless = $this->makeOwner('dayo');
        $this->me->forceFill(['referred_by_id' => $storeless->id])->save();
        $this->assertSame(['name' => 'Dayo Test', 'store_name' => null], $this->stats()['referred_by']);
    }

    public function test_each_referral_gets_a_plan_status_while_the_legacy_status_is_unchanged(): void
    {
        $paid = $this->makeOwner('paid', 'Paid Store', $this->me->id);
        $this->subscribe($paid, trial: false);
        $trial = $this->makeOwner('trial', 'Trial Store', $this->me->id);
        $this->subscribe($trial, trial: true);
        $lapsed = $this->makeOwner('lapsed', null, $this->me->id);
        $this->subscribe($lapsed, trial: false, endDate: now()->subDay());
        $cancelled = $this->makeOwner('cancelled', null, $this->me->id);
        $this->subscribe($cancelled, trial: false, status: 'expired');

        $stats = $this->stats();

        $this->assertSame(['paid', 'active'], [$this->referralNamed($stats, 'Paid Test')['plan_status'], $this->referralNamed($stats, 'Paid Test')['status']]);
        $this->assertSame(['trial', 'active'], [$this->referralNamed($stats, 'Trial Test')['plan_status'], $this->referralNamed($stats, 'Trial Test')['status']]);
        $this->assertSame(['none', 'pending'], [$this->referralNamed($stats, 'Lapsed Test')['plan_status'], $this->referralNamed($stats, 'Lapsed Test')['status']]);
        $this->assertSame(['none', 'pending'], [$this->referralNamed($stats, 'Cancelled Test')['plan_status'], $this->referralNamed($stats, 'Cancelled Test')['status']]);
        $this->assertSame('N/A', $this->referralNamed($stats, 'Lapsed Test')['store_name']);
        $this->assertSame(4, $stats['referrals_total']);
    }

    public function test_reward_earned_sums_only_this_referrers_earned_and_adjustment_rows_for_that_referral(): void
    {
        $paid = $this->makeOwner('paid', 'Paid Store', $this->me->id);
        $other = $this->makeOwner('other', 'Other Store', $this->me->id);
        $this->me->addCredits(800, 'reward', $paid->id);
        $this->me->addCredits(250.5, 'manual', $paid->id, 'admin_adjustment');
        $this->me->addCredits(100, 'unlinked');
        $this->me->deductCredits(50, 'spent');
        $this->upline->addCredits(999, 'someone else', $paid->id);

        $stats = $this->stats();

        $this->assertEquals(1050.5, $this->referralNamed($stats, 'Paid Test')['reward_earned']);
        $this->assertEquals(0, $this->referralNamed($stats, 'Other Test')['reward_earned']);
    }

    public function test_ledger_rows_name_the_referral_they_came_from(): void
    {
        $paid = $this->makeOwner('paid', 'Paid Store', $this->me->id);
        $this->me->addCredits(800, 'reward', $paid->id);
        $this->me->addCredits(100, 'unlinked');

        $transactions = collect($this->stats()['transactions']);

        $this->assertSame('Paid Test', $transactions->firstWhere('description', 'reward')['referred_user_name']);
        $this->assertSame($paid->id, $transactions->firstWhere('description', 'reward')['referred_user_id']);
        $this->assertNull($transactions->firstWhere('description', 'unlinked')['referred_user_name']);
        $this->assertArrayNotHasKey('referred_user', $transactions->first());
    }

    public function test_the_referral_list_is_capped_at_fifty_newest_first_with_the_true_total(): void
    {
        foreach (range(1, 52) as $i) {
            $user = $this->makeOwner("r{$i}", null, $this->me->id);
            $user->forceFill(['created_at' => now()->subMinutes(100 - $i)])->save();
        }

        $stats = $this->stats();

        $this->assertCount(50, $stats['referrals']);
        $this->assertSame(52, $stats['referrals_total']);
        $this->assertSame('R52 Test', $stats['referrals'][0]['name']);
    }

    public function test_the_referral_list_does_not_query_per_referral(): void
    {
        foreach (range(1, 5) as $i) {
            $this->subscribe($this->makeOwner("q{$i}", "Store {$i}", $this->me->id), trial: false);
        }
        $this->actingAs($this->me)->getJson('/api/v1/subscription/referral-stats')->assertStatus(200);

        DB::enableQueryLog();
        $this->actingAs($this->me)->getJson('/api/v1/subscription/referral-stats')->assertStatus(200);
        $fewReferralQueries = count(DB::getQueryLog());
        DB::flushQueryLog();

        foreach (range(6, 15) as $i) {
            $this->subscribe($this->makeOwner("q{$i}", "Store {$i}", $this->me->id), trial: true);
        }
        DB::flushQueryLog();
        $this->actingAs($this->me)->getJson('/api/v1/subscription/referral-stats')->assertStatus(200);

        $this->assertSame($fewReferralQueries, count(DB::getQueryLog()));
    }
}
