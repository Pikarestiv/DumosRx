<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminActivityHiddenFromStoreTest extends TestCase
{
    use RefreshDatabase;

    private const ADMIN_ONLY = ['ADMIN_IMPERSONATION', 'ADMIN_IMPERSONATION_END', 'ACCOUNT_SUSPENSION', 'ACCOUNT_UNSUSPENSION'];

    private User $superAdmin;

    private User $partner;

    private User $owner;

    private User $staff;

    private Store $store;

    private int $linkUsedId;

    protected function setUp(): void
    {
        parent::setUp();

        $this->superAdmin = User::create([
            'first_name' => 'Super', 'last_name' => 'Admin', 'email' => 'super@dumosrx.com', 'phone' => '+2348000000001',
            'password' => bcrypt('password'), 'role' => 'super_admin',
        ]);
        $this->partner = User::create([
            'first_name' => 'Partner', 'last_name' => 'Admin', 'email' => 'partner@dumosrx.com', 'phone' => '+2348000000002',
            'password' => bcrypt('password'), 'role' => 'platform_admin',
        ]);
        $this->owner = User::create([
            'first_name' => 'Store', 'last_name' => 'Owner', 'email' => 'owner@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner', 'is_active' => true,
        ]);
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Test Pharmacy', 'device_id' => 'WEB-TEST-1']);
        $this->staff = User::create([
            'first_name' => 'Till', 'last_name' => 'Staff', 'email' => 'staff@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'sales_staff', 'store_id' => $this->store->id,
        ]);
        SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]]]);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\CheckPermission::class,
            \App\Http\Middleware\CheckSubscription::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);

        $this->actingAs($this->superAdmin)->postJson("/api/v1/admin/stores/{$this->store->id}/impersonate")->assertOk();
        $this->postJson('/api/v1/admin/restore-session', ['token' => $this->superAdmin->createToken('admin-web')->plainTextToken])->assertOk();
        $this->postJson("/api/v1/admin/stores/{$this->store->id}/suspend")->assertOk();
        $this->postJson("/api/v1/admin/stores/{$this->store->id}/unsuspend")->assertOk();
        ActivityLog::create(['user_id' => $this->superAdmin->id, 'store_id' => $this->store->id, 'action' => 'ADMIN_DEMO_LINK_ISSUED', 'description' => 'Demo link']);
        ActivityLog::create(['user_id' => $this->partner->id, 'store_id' => $this->store->id, 'action' => 'GRANT_TRIAL', 'description' => 'Trial granted']);
        ActivityLog::create(['user_id' => $this->staff->id, 'store_id' => $this->store->id, 'action' => 'SALE_CREATED', 'description' => 'Sale']);
        $this->linkUsedId = ActivityLog::create([
            'user_id' => $this->owner->id, 'store_id' => $this->store->id, 'action' => 'ADMIN_ONBOARDING_LINK_USED',
            'description' => 'The one-time sign-in link for Test Pharmacy was used to sign in',
            'properties' => ['issued_by' => $this->superAdmin->id, 'device_id' => 'DRX-OWNERPHONE'],
        ])->id;
        ActivityLog::create(['user_id' => $this->owner->id, 'store_id' => $this->store->id, 'action' => 'SALE_RETURN', 'description' => 'Processed a sale return']);
        $this->assertSame(4, ActivityLog::whereIn('action', self::ADMIN_ONLY)->where('store_id', $this->store->id)->count());
    }

    private function dashboardActivities(User $as): array
    {
        $response = $this->actingAs($as)->getJson('/api/v1/dashboard/summary')->assertOk();

        return collect($response->json('stores'))->firstWhere('id', $this->store->id)['recent_activities'];
    }

    #[Test]
    public function the_store_dashboard_hides_admin_rows_and_never_serialises_an_actors_contact_details(): void
    {
        $activities = $this->dashboardActivities($this->owner);
        $json = json_encode($activities);

        $actions = collect($activities)->pluck('action')->all();
        $this->assertEmpty(array_intersect(self::ADMIN_ONLY, $actions));
        $this->assertNotContains('ADMIN_DEMO_LINK_ISSUED', $actions);
        $this->assertContains('SALE_CREATED', $actions);
        $this->assertContains('GRANT_TRIAL', $actions);
        foreach (['super@dumosrx.com', 'partner@dumosrx.com', 'staff@dumosrx.com', '+2348000000001', '+2348000000002', 'super_admin', 'platform_admin'] as $leak) {
            $this->assertStringNotContainsString($leak, $json);
        }

        $grant = collect($activities)->firstWhere('action', 'GRANT_TRIAL');
        $this->assertSame(['first_name' => 'Partner', 'last_name' => 'Admin', 'name' => 'Partner Admin'], $grant['user']);
    }

    #[Test]
    public function owner_and_staff_device_pulls_contain_no_admin_impersonation_or_suspension_rows(): void
    {
        foreach ([$this->owner, $this->staff] as $user) {
            $response = $this->actingAs($user)->withHeader('X-Store-Id', $this->store->id)
                ->postJson('/api/v1/app/sync/pull', ['last_synced' => []])->assertOk();
            $actions = collect($response->json('changes.audit_logs'))->pluck('action')->all();

            $this->assertEmpty(array_intersect([...self::ADMIN_ONLY, 'ADMIN_ONBOARDING_LINK_USED'], $actions), "{$user->role} pull");
            $this->assertContains('SALE_CREATED', $actions);
        }
    }

    #[Test]
    public function the_store_activity_log_leaves_out_an_owner_keyed_link_redemption_and_its_issuing_admin(): void
    {
        $response = $this->actingAs($this->owner)->getJson('/api/v1/logs')->assertOk();
        $actions = collect($response->json('data'))->pluck('action')->all();

        $this->assertNotContains('ADMIN_ONBOARDING_LINK_USED', $actions);
        $this->assertContains('SALE_RETURN', $actions);
        $this->assertContains('SALE_CREATED', $actions);
        $this->assertStringNotContainsString($this->superAdmin->id, $response->getContent());
    }

    #[Test]
    public function the_owners_alerts_leave_out_an_owner_keyed_link_redemption(): void
    {
        $ids = collect($this->actingAs($this->owner)->getJson('/api/v1/alerts')->assertOk()->json())->pluck('id');

        $this->assertNotContains($this->linkUsedId, $ids->all());
        $this->assertContains(ActivityLog::where('action', 'SALE_RETURN')->value('id'), $ids->all());
    }

    #[Test]
    public function the_admin_store_activity_still_shows_every_admin_row(): void
    {
        $recent = collect($this->actingAs($this->superAdmin)->getJson("/api/v1/admin/stores/{$this->store->id}")->assertOk()->json('recent_activity'));
        $activityTitles = collect($this->getJson("/api/v1/admin/stores/{$this->store->id}/activity")->assertOk()->json('days'))
            ->flatMap(fn ($day) => $day['events'])->pluck('title')->all();

        $this->assertSame(ActivityLog::orderByDesc('id')->limit(8)->pluck('id')->all(), $recent->pluck('id')->all());
        $this->assertEmpty(array_diff(['ADMIN_IMPERSONATION_END', 'ACCOUNT_SUSPENSION', 'ACCOUNT_UNSUSPENSION', 'ADMIN_ONBOARDING_LINK_USED'], $recent->pluck('action')->all()));
        $this->assertEmpty(array_diff(['Used as this store', 'Stopped using as this store', 'Store suspended', 'Store unsuspended', 'Set-up link used'], $activityTitles));
    }
}
