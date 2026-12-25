<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\Notification;
use App\Models\Permission;
use App\Models\Subscription;
use App\Models\User;
use App\Services\SubscriptionService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AdminEndTrialTest extends TestCase
{
    use BuildsPlanScheduleFixtures;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpPlanScheduleFixtures();
    }

    public function test_ending_a_trial_expires_it_now_and_drops_the_account_to_free(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $trial = $this->subscribe($owner, ['is_trial' => true, 'end_date' => now()->addDays(10)]);

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/stores/{$store->id}/end-trial")->assertOk();

        $trial->refresh();
        $this->assertSame('expired', $trial->status);
        $this->assertTrue($trial->end_date->equalTo(now()));
        $this->assertSame('free', $this->plan($owner));
        $this->assertSame('lapsed', app(SubscriptionService::class)->subscriptionState($owner->fresh()));

        $log = ActivityLog::where('action', 'END_FREE_TRIAL')->sole();
        $this->assertSame($this->superAdmin->id, $log->user_id);
        $this->assertStringContainsString($store->name, $log->description);

        $notice = Notification::where('user_id', $owner->id)->sole();
        $this->assertSame('Free Trial Ended', $notice->title);
        $this->assertStringContainsString('now on the Free plan', $notice->message);
    }

    public function test_ending_a_trial_starts_a_plan_queued_behind_it_immediately_with_its_full_term(): void
    {
        [$owner] = $this->makeStoreOwner();
        $trial = $this->subscribe($owner, ['is_trial' => true, 'end_date' => now()->addDays(10)]);
        $queued = $this->subscribe($owner, [
            'plan_name' => 'enterprise',
            'status' => Subscription::SCHEDULED,
            'start_date' => $trial->end_date,
            'end_date' => $trial->end_date->copy()->addMonth(),
        ]);
        $term = $queued->start_date->diffInSeconds($queued->end_date);

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$owner->id}/end-trial")->assertOk();

        $queued->refresh();
        $this->assertSame('active', $queued->status);
        $this->assertTrue($queued->start_date->equalTo(now()));
        $this->assertEquals($term, $queued->start_date->diffInSeconds($queued->end_date));
        $this->assertSame('enterprise', $this->plan($owner));

        $notice = Notification::where('user_id', $owner->id)->sole();
        $this->assertStringContainsString("Enterprise plan has started today and runs until {$queued->end_date->format('d/m/Y')}", $notice->message);
        $this->assertStringContainsString('started the scheduled enterprise plan', ActivityLog::where('action', 'END_FREE_TRIAL')->sole()->description);
    }

    public function test_ending_a_trial_while_a_paid_plan_still_covers_pulls_the_queued_plan_forward_to_its_end(): void
    {
        [$owner] = $this->makeStoreOwner();
        $paid = $this->subscribe($owner, ['end_date' => now()->addDays(10)]);
        $trial = $this->subscribe($owner, ['is_trial' => true, 'plan_name' => 'enterprise', 'end_date' => now()->addDays(30)]);
        $queued = $this->subscribe($owner, [
            'plan_name' => 'enterprise',
            'status' => Subscription::SCHEDULED,
            'start_date' => $trial->end_date,
            'end_date' => $trial->end_date->copy()->addMonth(),
        ]);
        $term = $queued->start_date->diffInSeconds($queued->end_date);

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$owner->id}/end-trial")->assertOk();

        $queued->refresh();
        $this->assertSame(Subscription::SCHEDULED, $queued->status);
        $this->assertTrue($queued->start_date->equalTo($paid->end_date));
        $this->assertEquals($term, $queued->start_date->diffInSeconds($queued->end_date));
        $this->assertSame('pro', $this->plan($owner));

        $this->travelTo($paid->end_date);
        $this->assertSame('enterprise', $this->plan($owner));

        $notice = Notification::where('user_id', $owner->id)->sole();
        $this->assertStringContainsString("Pro plan continues until {$paid->end_date->format('d/m/Y')}", $notice->message);
        $this->assertStringContainsString("Enterprise plan now starts on {$paid->end_date->format('d/m/Y')}", $notice->message);
        $this->assertStringNotContainsString('Free plan', $notice->message);
    }

    public function test_it_is_rejected_when_there_is_no_active_trial_and_leaves_paid_time_alone(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $paid = $this->subscribe($owner, ['end_date' => now()->addMonths(3)]);
        $this->subscribe($owner, ['is_trial' => true, 'status' => 'expired', 'end_date' => now()->subDay()]);

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/stores/{$store->id}/end-trial")
            ->assertStatus(422)
            ->assertJsonValidationErrors(['trial']);

        $paid->refresh();
        $this->assertSame('active', $paid->status);
        $this->assertTrue($paid->end_date->equalTo(now()->addMonths(3)));
        $this->assertSame(0, ActivityLog::where('action', 'END_FREE_TRIAL')->count());
        $this->assertSame(0, Notification::where('user_id', $owner->id)->count());
    }

    public function test_the_store_and_user_lists_flag_only_accounts_on_an_active_trial(): void
    {
        [$trialOwner, $trialStore] = $this->makeStoreOwner();
        $this->subscribe($trialOwner, ['is_trial' => true, 'end_date' => now()->addDays(5)]);
        [$paidOwner, $paidStore] = $this->makeStoreOwner();
        $this->subscribe($paidOwner);
        [$lapsedOwner, $lapsedStore] = $this->makeStoreOwner();
        $this->subscribe($lapsedOwner, ['is_trial' => true, 'end_date' => now()->subMinute()]);

        $stores = collect($this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores')->assertOk()->json('data'))->keyBy('id');
        $users = collect($this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users')->assertOk()->json('data'))->keyBy('id');

        $this->assertTrue($stores[$trialStore->id]['on_trial']);
        $this->assertFalse($stores[$paidStore->id]['on_trial']);
        $this->assertFalse($stores[$lapsedStore->id]['on_trial']);
        $this->assertTrue($users[$trialOwner->id]['on_trial']);
        $this->assertFalse($users[$paidOwner->id]['on_trial']);
        $this->assertFalse($users[$lapsedOwner->id]['on_trial']);
        $this->assertFalse($users[$this->superAdmin->id]['on_trial']);
    }

    public function test_ending_a_trial_locks_the_owner_row_before_reading_the_trial(): void
    {
        [$owner] = $this->makeStoreOwner();
        $this->subscribe($owner, ['is_trial' => true, 'end_date' => now()->addDays(5)]);
        $this->logQueriesWithLocksVisible();

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/users/{$owner->id}/end-trial")->assertOk();

        $this->assertOwnerLockedBefore(fn ($q) => str_contains($q, 'from "subscriptions"') && str_contains($q, '"is_trial" = ?'));
    }

    public function test_the_store_list_user_list_and_store_detail_agree_on_who_is_on_trial(): void
    {
        $cases = [
            'trial' => [['is_trial' => true, 'end_date' => now()->addDays(5)], true],
            'cancelled trial' => [['is_trial' => true, 'status' => 'cancelled', 'end_date' => now()->addDays(5)], false],
            'paid' => [[], false],
        ];
        $owners = [];
        foreach ($cases as $label => [$attributes, $expected]) {
            [$owner, $store] = $this->makeStoreOwner();
            $this->subscribe($owner, $attributes);
            $owners[$label] = [$owner, $store, $expected];
        }

        $stores = collect($this->actingAs($this->superAdmin)->getJson('/api/v1/admin/stores')->assertOk()->json('data'))->keyBy('id');
        $users = collect($this->actingAs($this->superAdmin)->getJson('/api/v1/admin/users')->assertOk()->json('data'))->keyBy('id');

        foreach ($owners as $label => [$owner, $store, $expected]) {
            $detail = $this->actingAs($this->superAdmin)->getJson("/api/v1/admin/stores/{$store->id}")->assertOk()->json();
            $this->assertSame($expected, $stores[$store->id]['on_trial'], "store list: {$label}");
            $this->assertSame($expected, $users[$owner->id]['on_trial'], "user list: {$label}");
            $this->assertSame($expected, $detail['on_trial'], "store detail: {$label}");
        }
    }

    public function test_an_unknown_store_is_a_404(): void
    {
        $this->actingAs($this->superAdmin)->postJson('/api/v1/admin/stores/missing/end-trial')->assertNotFound();
    }

    public function test_a_store_owner_cannot_end_trials_or_read_schedules(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $trial = $this->subscribe($owner, ['is_trial' => true]);

        $this->actingAs($owner)->postJson("/api/v1/admin/stores/{$store->id}/end-trial")->assertForbidden();
        $this->actingAs($owner)->postJson("/api/v1/admin/users/{$owner->id}/end-trial")->assertForbidden();
        $this->actingAs($owner)->getJson("/api/v1/admin/stores/{$store->id}/plan-schedule")->assertForbidden();

        $this->assertSame('active', $trial->fresh()->status);
    }

    public function test_platform_staff_need_the_grant_trials_permission(): void
    {
        [$owner, $store] = $this->makeStoreOwner();
        $trial = $this->subscribe($owner, ['is_trial' => true]);
        $staff = User::create([
            'first_name' => 'Platform',
            'last_name' => 'Admin',
            'email' => 'staff@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'platform_admin',
        ]);
        $grant = fn (string $slug) => $staff->permissions()->attach(Permission::firstOrCreate(['slug' => $slug], ['name' => $slug])->id, ['granted' => true]);
        $grant('manage_platform');

        $this->actingAs($staff)->postJson("/api/v1/admin/stores/{$store->id}/end-trial")->assertForbidden();
        $this->assertSame('active', $trial->fresh()->status);

        $grant('grant_trials');
        $this->actingAs($staff->fresh())->postJson("/api/v1/admin/stores/{$store->id}/end-trial")->assertOk();
        $this->assertSame('expired', $trial->fresh()->status);
    }
}
