<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\Role;
use App\Models\Store;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminSignInLinkRedemptionAuditTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);

        $this->owner = User::create([
            'first_name' => 'Real', 'last_name' => 'Owner', 'email' => 'real-owner@example.com',
            'password' => bcrypt('password'), 'role' => 'store_owner', 'is_active' => true, 'email_verified_at' => now(),
        ]);
        $this->store = Store::create([
            'user_id' => $this->owner->id, 'name' => 'Real Pharmacy', 'store_slug' => 'real-pharmacy',
            'device_id' => 'DRX-REAL', 'status' => 'Active',
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    #[Test]
    public function redeeming_an_onboarding_link_logs_the_owner_the_store_the_device_and_the_issuing_admin(): void
    {
        $admin = $this->admin();
        $key = $this->issue($admin, 'onboarding-link');

        $this->withHeaders(['X-Device-Id' => 'DRX-CLIENTPHONE', 'User-Agent' => 'OwnerPhone/1.0'])->consume($key)->assertOk();

        $used = ActivityLog::where('action', 'ADMIN_ONBOARDING_LINK_USED')->sole();
        $this->assertSame(
            [$this->owner->id, $this->store->id, 'OwnerPhone/1.0', ['issued_by' => $admin->id, 'device_id' => 'DRX-CLIENTPHONE']],
            [$used->user_id, $used->store_id, $used->user_agent, $used->properties],
        );
        $this->assertNotNull($used->ip_address);
        $this->assertStringNotContainsString($key, json_encode($used->toArray()));
    }

    #[Test]
    public function a_key_issued_before_the_cache_held_the_admin_still_redeems_and_logs_no_issuer(): void
    {
        Cache::put('onboarding_link:legacy-plain-string-key', $this->store->id, 1800);

        $this->postJson('/api/v1/auth/demo-link/peek', ['key' => 'legacy-plain-string-key'])->assertOk()->assertJsonPath('store_id', $this->store->id);
        $this->consume('legacy-plain-string-key')->assertOk()->assertJsonPath('store_id', $this->store->id);

        $used = ActivityLog::where('action', 'ADMIN_ONBOARDING_LINK_USED')->sole();
        $this->assertNull($used->properties['issued_by']);
        $this->assertSame($this->store->id, $used->store_id);
    }

    #[Test]
    public function an_expired_spent_or_unknown_key_logs_nothing(): void
    {
        Carbon::setTestNow('2026-12-04 10:00:00');
        $expired = $this->issue($this->admin(), 'onboarding-link');
        $spent = $this->issue($this->admin(), 'onboarding-link');
        $this->consume($spent)->assertOk();

        Carbon::setTestNow('2026-12-04 10:30:01');
        $this->consume($expired)->assertNotFound();
        $this->consume($spent)->assertNotFound();
        $this->consume('not-a-real-key')->assertNotFound();

        $this->assertSame(1, ActivityLog::where('action', 'ADMIN_ONBOARDING_LINK_USED')->count());
    }

    #[Test]
    public function each_use_of_a_demo_link_names_the_admin_who_last_issued_it(): void
    {
        $this->store->update(['is_demo' => true]);
        $first = $this->admin();
        $latest = $this->admin();
        $key = $this->issue($first, 'demo-link');
        $this->issue($latest, 'demo-link');

        $this->withHeaders(['X-Device-Id' => 'DRX-DEMOTAB'])->consume($key)->assertOk();
        $this->consume($key)->assertOk();

        $used = ActivityLog::where('action', 'ADMIN_DEMO_LINK_USED')->orderBy('id')->get();
        $this->assertCount(2, $used);
        $this->assertSame(['issued_by' => $latest->id, 'device_id' => 'DRX-DEMOTAB'], $used[0]->properties);
        $this->assertSame([$this->owner->id, $this->store->id], [$used[0]->user_id, $used[0]->store_id]);
        $this->assertSame(0, ActivityLog::where('action', 'ADMIN_ONBOARDING_LINK_USED')->count());
    }

    #[Test]
    public function the_stores_own_dashboard_no_longer_shows_admin_issued_sign_in_rows(): void
    {
        $admin = $this->admin();
        $this->consume($this->issue($admin, 'onboarding-link'))->assertOk();
        $this->actingAs($admin)->postJson("/api/v1/admin/stores/{$this->store->id}/relink-code")->assertOk();
        $this->app['auth']->forgetGuards();
        ActivityLog::create(['user_id' => $this->owner->id, 'store_id' => $this->store->id, 'action' => 'PRODUCT_CREATED', 'description' => 'Added Paracetamol']);
        $this->assertSame(4, ActivityLog::where('store_id', $this->store->id)->count());

        $rows = collect($this->actingAs($this->owner)->getJson('/api/v1/dashboard/summary')->assertOk()->json('stores'))
            ->flatMap(fn (array $store) => $store['recent_activities']);

        $this->assertSame(['PRODUCT_CREATED'], $rows->pluck('action')->all());
        $this->assertStringNotContainsString($admin->email, json_encode($rows));
    }

    private function consume(string $key)
    {
        return $this->postJson('/api/v1/auth/demo-link/consume', ['key' => $key]);
    }

    private function issue(User $admin, string $route): string
    {
        $key = $this->actingAs($admin)->postJson("/api/v1/admin/stores/{$this->store->id}/{$route}")->assertOk()->json('key');
        $this->app['auth']->forgetGuards();

        return $key;
    }

    private function admin(): User
    {
        return User::create([
            'first_name' => 'Admin', 'last_name' => 'Super', 'email' => 'super-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'super_admin',
            'role_id' => Role::where('slug', 'super_admin')->firstOrFail()->id, 'is_active' => true,
        ]);
    }
}
