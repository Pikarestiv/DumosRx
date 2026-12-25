<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\Notification;
use App\Models\PaymentTransaction;
use App\Models\Subscription;
use App\Services\SubscriptionService;
use Illuminate\Database\Query\Builder;
use Illuminate\Database\Query\Grammars\SQLiteGrammar;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AdminPlanSchedulingTest extends TestCase
{
    use BuildsPlanScheduleFixtures;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPlanScheduleFixtures();
    }

    private function activate(string $storeId, array $body = [])
    {
        return $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/stores/{$storeId}/activate-plan", array_merge([
            'plan' => 'enterprise',
            'billing_cycle' => 'monthly',
            'amount' => 15000,
        ], $body));
    }

    public function test_omitting_start_replaces_the_current_trial_immediately_as_before(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $trial = $this->subscribe($owner, ['is_trial' => true, 'end_date' => now()->addDays(5)]);

        $this->activate($store->id)->assertOk();

        $this->assertSame('expired', $trial->fresh()->status);
        $new = Subscription::where('user_id', $owner->id)->where('id', '!=', $trial->id)->sole();
        $this->assertSame('active', $new->status);
        $this->assertTrue($new->start_date->equalTo(now()));
        $this->assertTrue($new->end_date->equalTo(now()->addMonth()));
        $this->assertSame('enterprise', $this->plan($owner));
    }

    public function test_after_current_queues_the_plan_behind_a_trial_without_losing_trial_days(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $trialEnd = now()->addDays(5);
        $trial = $this->subscribe($owner, ['is_trial' => true, 'end_date' => $trialEnd]);

        $this->activate($store->id, ['start' => 'after_current', 'reference' => 'GTB-1'])->assertOk();

        $this->assertSame('active', $trial->fresh()->status);
        $this->assertTrue($trial->fresh()->end_date->equalTo($trialEnd));
        $queued = Subscription::where('user_id', $owner->id)->where('status', 'scheduled')->sole();
        $this->assertTrue($queued->start_date->equalTo($trialEnd));
        $this->assertTrue($queued->end_date->equalTo($trialEnd->copy()->addMonth()));
        $this->assertFalse($queued->is_trial);

        $txn = PaymentTransaction::where('subscription_id', $queued->id)->sole();
        $this->assertSame('GTB-1', $txn->provider_reference);
        $this->assertSame('success', $txn->status);
        $this->assertSame($store->id, $txn->metadata['store_id']);

        $notice = Notification::where('user_id', $owner->id)->sole();
        $this->assertSame('Subscription Scheduled', $notice->title);
        $this->assertStringContainsString("starts on {$trialEnd->format('d/m/Y')}", $notice->message);
        $this->assertStringContainsString("until {$trialEnd->copy()->addMonth()->format('d/m/Y')}", $notice->message);

        $log = ActivityLog::where('action', 'ACTIVATE_PAID_PLAN')->sole();
        $this->assertStringContainsString("scheduled to start {$trialEnd->toDateString()}", $log->description);

        $this->assertSame('pro', $this->plan($owner));
    }

    public function test_after_current_queues_a_yearly_plan_behind_a_paid_plan(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $paidEnd = now()->addDays(20);
        $paid = $this->subscribe($owner, ['plan_name' => 'starter', 'end_date' => $paidEnd]);

        $this->activate($store->id, ['start' => 'after_current', 'billing_cycle' => 'yearly'])->assertOk();

        $this->assertSame('active', $paid->fresh()->status);
        $queued = Subscription::where('user_id', $owner->id)->where('status', 'scheduled')->sole();
        $this->assertTrue($queued->start_date->equalTo($paidEnd));
        $this->assertTrue($queued->end_date->equalTo($paidEnd->copy()->addYear()));
        $this->assertSame('starter', $this->plan($owner));
    }

    public function test_after_current_is_rejected_when_there_is_no_current_subscription(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $this->subscribe($owner, ['status' => 'expired', 'end_date' => now()->subDays(10)]);

        $this->activate($store->id, ['start' => 'after_current'])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['start']);

        $this->assertSame(1, Subscription::where('user_id', $owner->id)->count());
        $this->assertSame(0, PaymentTransaction::count());
        $this->assertSame(0, Notification::where('user_id', $owner->id)->count());
    }

    public function test_an_unknown_start_value_is_rejected(): void
    {
        [, $store] = $this->makeStoreOwner();

        $this->activate($store->id, ['start' => 'tomorrow'])->assertStatus(422)->assertJsonValidationErrors(['start']);
    }

    public function test_only_one_plan_can_be_queued_and_it_blocks_now_and_grant_trial_too(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $this->subscribe($owner, ['is_trial' => true, 'end_date' => now()->addDays(5)]);
        $this->activate($store->id, ['start' => 'after_current'])->assertOk();

        $this->activate($store->id, ['start' => 'after_current'])->assertStatus(422)->assertJsonValidationErrors(['start']);
        $this->activate($store->id, ['start' => 'now'])->assertStatus(422)->assertJsonValidationErrors(['start']);
        $this->actingAs($this->superAdmin)
            ->postJson("/api/v1/admin/stores/{$store->id}/grant-trial", ['plan' => 'pro', 'duration' => '14 days'])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['start']);

        $this->assertSame(1, Subscription::where('user_id', $owner->id)->where('status', 'scheduled')->count());
        $this->assertSame(1, Subscription::where('user_id', $owner->id)->where('status', 'active')->count());
        $this->assertSame(1, PaymentTransaction::count());
    }

    public function test_queueing_locks_the_owner_row_before_checking_for_an_existing_queued_plan(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $this->subscribe($owner, ['is_trial' => true, 'end_date' => now()->addDays(5)]);
        DB::connection()->setQueryGrammar(new class(DB::connection()) extends SQLiteGrammar
        {
            protected function compileLock(Builder $query, $value)
            {
                return $value === true ? '/* for update */' : '';
            }
        });
        DB::enableQueryLog();

        $this->activate($store->id, ['start' => 'after_current'])->assertOk();

        $sql = array_column(DB::getQueryLog(), 'query');
        $lock = collect($sql)->search(fn ($q) => str_contains($q, 'from "users"') && str_contains($q, '/* for update */'));
        $check = collect($sql)->search(fn ($q) => str_contains($q, 'from "subscriptions"') && str_contains($q, '"status" = ?') && str_contains($q, '"start_date" > ?'));
        $this->assertIsInt($lock);
        $this->assertIsInt($check);
        $this->assertLessThan($check, $lock);
    }

    public function test_now_still_refuses_to_shorten_a_longer_paid_plan(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $annual = $this->subscribe($owner, ['end_date' => now()->addMonths(9)]);

        $this->activate($store->id, ['start' => 'now'])
            ->assertStatus(500)
            ->assertJsonPath('error', 'Failed to activate plan: Store already has an active subscription that extends beyond this billing cycle. Activating this plan would shorten their remaining paid time; extend or cancel it first.');

        $this->assertSame('active', $annual->fresh()->status);
        $this->assertSame(1, Subscription::where('user_id', $owner->id)->count());
        $this->assertSame(0, PaymentTransaction::count());
    }

    public function test_after_current_measures_the_shorten_guard_against_the_queued_plans_real_end(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $annualEnd = now()->addMonths(9);
        $this->subscribe($owner, ['end_date' => $annualEnd]);

        $this->activate($store->id, ['start' => 'after_current'])->assertOk();

        $queued = Subscription::where('user_id', $owner->id)->where('status', 'scheduled')->sole();
        $this->assertTrue($queued->end_date->equalTo($annualEnd->copy()->addMonth()));
    }

    public function test_the_queued_plan_grants_nothing_before_start_and_takes_over_exactly_at_start(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $trialEnd = now()->addDays(5);
        $this->subscribe($owner, ['is_trial' => true, 'end_date' => $trialEnd]);
        $this->activate($store->id, ['start' => 'after_current'])->assertOk();

        $this->travelTo($trialEnd->copy()->subSecond());
        $this->assertSame('pro', $this->plan($owner));

        $this->travelTo($trialEnd);
        $this->assertSame('enterprise', $this->plan($owner));
        $this->assertSame('active', app(SubscriptionService::class)->subscriptionState($owner));

        $this->travelTo($trialEnd->copy()->addDays(10));
        $this->assertSame('enterprise', $this->plan($owner));

        $this->travelTo($trialEnd->copy()->addMonth()->addSecond());
        $this->assertSame('in_grace', app(SubscriptionService::class)->subscriptionState($owner));

        $this->travelTo($trialEnd->copy()->addMonth()->addDays(2));
        $this->assertSame('free', $this->plan($owner));
    }

    public function test_the_activation_command_flips_due_scheduled_rows_only(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $trialEnd = now()->addDays(5);
        $this->subscribe($owner, ['is_trial' => true, 'end_date' => $trialEnd]);
        $this->activate($store->id, ['start' => 'after_current'])->assertOk();

        $this->artisan('subscriptions:activate-scheduled')->assertSuccessful();
        $this->assertSame(1, Subscription::where('status', 'scheduled')->count());

        $this->travelTo($trialEnd);
        $this->artisan('subscriptions:activate-scheduled')->assertSuccessful();
        $this->assertSame(0, Subscription::where('status', 'scheduled')->count());
        $this->assertSame(2, Subscription::where('user_id', $owner->id)->where('status', 'active')->count());
        $this->assertSame('enterprise', $this->plan($owner));
    }

    public function test_the_user_route_supports_after_current(): void
    {
        [$owner] = $this->makeStoreOwner();
        $trialEnd = now()->addDays(3);
        $this->subscribe($owner, ['is_trial' => true, 'end_date' => $trialEnd]);

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$owner->id}/activate-plan", [
            'plan' => 'starter',
            'billing_cycle' => 'monthly',
            'amount' => 5000,
            'start' => 'after_current',
        ])->assertOk();

        $queued = Subscription::where('user_id', $owner->id)->where('status', 'scheduled')->sole();
        $this->assertTrue($queued->start_date->equalTo($trialEnd));
        $this->assertSame($owner->id, PaymentTransaction::sole()->metadata['user_id']);
        $notice = Notification::where('user_id', $owner->id)->sole();
        $this->assertSame('Subscription Scheduled', $notice->title);
        $this->assertStringContainsString($trialEnd->format('d/m/Y'), $notice->message);

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$owner->id}/activate-plan", [
            'plan' => 'starter',
            'billing_cycle' => 'monthly',
            'amount' => 5000,
            'start' => 'after_current',
        ])->assertStatus(422);
    }
}
