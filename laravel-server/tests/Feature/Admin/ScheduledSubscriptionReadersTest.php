<?php

namespace Tests\Feature\Admin;

use App\Models\Subscription;
use App\Services\Admin\AdminSubscriptionLifecycleService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ScheduledSubscriptionReadersTest extends TestCase
{
    use BuildsPlanScheduleFixtures;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPlanScheduleFixtures();
    }

    private function queueBehindTrial(int $trialDays = 5): array
    {
        [$owner, $store] = $this->makeStoreOwner();
        $trial = $this->subscribe($owner, ['is_trial' => true, 'end_date' => now()->addDays($trialDays), 'license_key' => 'DRX-TRIAL-1']);
        $queued = $this->subscribe($owner, [
            'plan_name' => 'enterprise',
            'status' => Subscription::SCHEDULED,
            'start_date' => $trial->end_date,
            'end_date' => $trial->end_date->copy()->addMonth(),
            'license_key' => 'DRX-QUEUED-1',
        ]);

        return [$owner, $store, $trial, $queued];
    }

    public function test_the_customer_status_shows_the_current_plan_and_the_queued_one(): void
    {
        [$owner, , $trial, $queued] = $this->queueBehindTrial();

        $this->actingAs($owner)->getJson('/api/v1/subscription/status')
            ->assertOk()
            ->assertJsonPath('plan', 'pro')
            ->assertJsonPath('is_trial', true)
            ->assertJsonPath('license_key', $trial->license_key)
            ->assertJsonPath('scheduled.plan', 'enterprise')
            ->assertJsonPath('scheduled.starts_at', $queued->start_date->toJSON());
    }

    public function test_the_customer_status_has_a_null_schedule_when_nothing_is_queued(): void
    {
        [$owner] = $this->makeStoreOwner();
        $this->subscribe($owner);

        $this->actingAs($owner)->getJson('/api/v1/subscription/status')
            ->assertOk()
            ->assertJsonPath('scheduled', null);
    }

    public function test_a_queued_license_key_does_not_verify_until_it_starts(): void
    {
        [$owner, , $trial] = $this->queueBehindTrial();
        $verify = fn () => $this->actingAs($owner)->postJson('/api/v1/subscription/verify-license', ['license_key' => 'DRX-QUEUED-1', 'machine_id' => 'M-1']);

        $verify()->assertStatus(403)->assertExactJson([
            'valid' => false,
            'message' => "This plan has not started yet. It starts on {$trial->end_date->format('d/m/Y')}.",
        ]);

        $this->travelTo($trial->end_date);
        $verify()->assertOk()->assertJsonPath('plan', 'enterprise');
    }

    public function test_admin_store_detail_shows_the_governing_plan_and_the_queued_one(): void
    {
        [, $store, $trial, $queued] = $this->queueBehindTrial();

        $this->actingAs($this->superAdmin)->getJson("/api/v1/admin/stores/{$store->id}")
            ->assertOk()
            ->assertJsonPath('subscription.plan', 'pro')
            ->assertJsonPath('subscription.is_trial', true)
            ->assertJsonPath('subscription.end_date', $trial->end_date->format('M d, Y'))
            ->assertJsonPath('subscription.scheduled.plan', 'enterprise')
            ->assertJsonPath('subscription.scheduled.start_date', $queued->start_date->toIso8601String());
    }

    public function test_admin_store_list_shows_the_current_plan_not_the_queued_one(): void
    {
        [, $store] = $this->queueBehindTrial();

        $row = collect($this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores')->assertOk()->json('data'))
            ->firstWhere('id', $store->id);

        $this->assertSame('pro', $row['plan']);
    }

    public function test_plan_schedule_endpoint_reports_current_and_queued_for_store_and_user(): void
    {
        [$owner, $store, $trial, $queued] = $this->queueBehindTrial();

        foreach (["stores/{$store->id}", "users/{$owner->id}"] as $target) {
            $this->actingAs($this->superAdmin)->getJson("/api/v1/admin/{$target}/plan-schedule")
                ->assertOk()
                ->assertJsonPath('current.plan', 'pro')
                ->assertJsonPath('current.is_trial', true)
                ->assertJsonPath('current.end_date', $trial->end_date->toIso8601String())
                ->assertJsonPath('scheduled.plan', 'enterprise')
                ->assertJsonPath('scheduled.start_date', $queued->start_date->toIso8601String());
        }
    }

    public function test_plan_schedule_endpoint_says_how_long_other_plans_cover_once_the_trial_is_ended(): void
    {
        [$owner] = $this->makeStoreOwner();
        $paid = $this->subscribe($owner, ['end_date' => now()->addDays(10)]);
        $trial = $this->subscribe($owner, ['is_trial' => true, 'end_date' => now()->addDays(30)]);
        $url = "/api/v1/admin/users/{$owner->id}/plan-schedule";

        $this->actingAs($this->superAdmin)->getJson($url)
            ->assertOk()
            ->assertJsonPath('trial.end_date', $trial->end_date->toIso8601String())
            ->assertJsonPath('covered_after_trial_until', $paid->end_date->toIso8601String());

        $paid->update(['status' => 'expired']);
        $this->actingAs($this->superAdmin)->getJson($url)
            ->assertOk()
            ->assertJsonPath('trial.is_trial', true)
            ->assertJsonPath('covered_after_trial_until', null);
    }

    public function test_plan_schedule_endpoint_is_empty_for_an_account_with_no_subscription(): void
    {
        [$owner] = $this->makeStoreOwner();

        $this->actingAs($this->superAdmin)->getJson("/api/v1/admin/users/{$owner->id}/plan-schedule")
            ->assertOk()
            ->assertExactJson(['current' => null, 'scheduled' => null, 'trial' => null, 'covered_after_trial_until' => null]);
    }

    public function test_an_owner_with_a_queued_plan_is_left_off_the_trials_ending_worklist(): void
    {
        [$queuedOwner] = $this->queueBehindTrial(3);
        [$plainOwner] = $this->makeStoreOwner();
        $this->subscribe($plainOwner, ['is_trial' => true, 'end_date' => now()->addDays(3)]);

        $ids = collect(app(AdminSubscriptionLifecycleService::class)->trialsEnding(7)['data'])->pluck('user_id');

        $this->assertContains($plainOwner->id, $ids);
        $this->assertNotContains($queuedOwner->id, $ids);
    }

    public function test_the_activity_feed_does_not_report_a_queued_plan_as_started(): void
    {
        [, , $trial, $queued] = $this->queueBehindTrial();

        $ids = collect($this->actingAs($this->superAdmin)->getJson('/api/v1/admin/activity-feed?type=subscription')->assertOk()->json('events'))->pluck('id');

        $this->assertContains('subscription_started:'.$trial->id, $ids);
        $this->assertNotContains('subscription_started:'.$queued->id, $ids);
    }
}
