<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\Role;
use App\Models\Store;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreOnboardingLinkTest extends TestCase
{
    use RefreshDatabase;

    protected User $owner;

    protected Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);

        $this->owner = User::create([
            'first_name' => 'Real',
            'last_name' => 'Owner',
            'email' => 'real-owner@example.com',
            'password' => bcrypt('password'),
            'role' => 'store_owner',
            'is_active' => true,
            'email_verified_at' => now(),
        ]);

        $this->store = Store::create([
            'user_id' => $this->owner->id,
            'name' => 'Real Pharmacy',
            'store_slug' => 'real-pharmacy',
            'device_id' => 'DRX-REAL',
            'status' => 'Active',
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    #[Test]
    public function generating_returns_a_fresh_key_with_its_lifetime_and_logs_the_store_without_the_key(): void
    {
        $admin = $this->userWithRole('super_admin');

        $response = $this->actingAs($admin)->postJson($this->generateUrl())->assertOk();
        $second = $this->actingAs($admin)->postJson($this->generateUrl())->assertOk()->json('key');

        $key = $response->json('key');
        $this->assertSame(48, strlen($key));
        $this->assertNotSame($key, $second);
        $this->assertSame(30 * 60, $response->json('expires_in'));

        $logs = ActivityLog::where('action', 'ADMIN_ONBOARDING_LINK_ISSUED')->get();
        $this->assertCount(2, $logs);
        $this->assertSame($admin->id, $logs[0]->user_id);
        $this->assertSame($this->store->id, $logs[0]->store_id);
        $this->assertStringContainsString('Real Pharmacy', $logs[0]->description);
        $this->assertStringNotContainsString($key, json_encode($logs[0]->toArray()));
    }

    #[Test]
    public function generating_requires_the_impersonate_store_permission(): void
    {
        $this->actingAs($this->userWithRole('agent'))->postJson($this->generateUrl())->assertForbidden();
        $this->app['auth']->forgetGuards();
        $this->postJson($this->generateUrl())->assertUnauthorized();

        $this->assertSame(0, ActivityLog::where('action', 'ADMIN_ONBOARDING_LINK_ISSUED')->count());
    }

    #[Test]
    public function a_store_whose_owner_was_deleted_is_refused(): void
    {
        $this->owner->delete();

        $this->actingAs($this->userWithRole('super_admin'))
            ->postJson($this->generateUrl())
            ->assertStatus(422)
            ->assertJsonMissingPath('key');

        $this->assertSame(0, ActivityLog::where('action', 'ADMIN_ONBOARDING_LINK_ISSUED')->count());
    }

    #[Test]
    public function an_issued_link_stops_working_if_the_owner_is_deleted_before_it_is_opened(): void
    {
        $key = $this->issueKey();
        $this->owner->delete();

        $this->consume($key)->assertNotFound()->assertJsonMissingPath('token');
    }

    #[Test]
    public function a_demo_store_is_pointed_at_its_permanent_demo_link(): void
    {
        $this->store->update(['is_demo' => true]);

        $this->actingAs($this->userWithRole('super_admin'))
            ->postJson($this->generateUrl())
            ->assertStatus(422)
            ->assertJsonMissingPath('key')
            ->assertJsonPath('message', fn (string $message) => str_contains($message, 'demo link'));
    }

    #[Test]
    public function the_link_signs_in_as_the_owner_once_and_then_answers_like_an_unknown_key(): void
    {
        $key = $this->issueKey();

        $response = $this->withHeaders(['X-Device-Id' => 'DRX-CLIENTPHONE'])->consume($key)->assertOk();

        $this->assertSame($this->owner->id, $response->json('user.id'));
        $this->assertSame($this->store->id, $response->json('store_id'));
        $this->assertIsArray($response->json('user.effective_permissions'));
        $this->assertSame('DRX-CLIENTPHONE', $this->owner->tokens()->where('name', 'Onboarding Link Token')->value('device_id'));

        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', 'Bearer '.$response->json('token'))
            ->getJson('/api/v1/user')
            ->assertOk()
            ->assertJsonPath('id', $this->owner->id);

        $this->app['auth']->forgetGuards();
        $reused = $this->consume($key)->assertNotFound()->assertJsonMissingPath('token');
        $unknown = $this->consume('not-a-real-key')->assertNotFound();
        $this->assertSame($unknown->json(), $reused->json());
        $this->assertSame(1, $this->owner->tokens()->where('name', 'Onboarding Link Token')->count());
    }

    #[Test]
    public function the_link_works_until_thirty_minutes_and_not_after(): void
    {
        Carbon::setTestNow('2026-12-04 10:00:00');
        $stillValid = $this->issueKey();
        $expired = $this->issueKey();

        Carbon::setTestNow('2026-12-04 10:29:59');
        $this->consume($stillValid)->assertOk();

        Carbon::setTestNow('2026-12-04 10:30:01');
        $this->consume($expired)->assertNotFound()->assertJsonMissingPath('token');
    }

    #[Test]
    public function the_lifetime_follows_config(): void
    {
        config(['dumos.onboarding_link_ttl_minutes' => 5]);
        Carbon::setTestNow('2026-12-04 10:00:00');

        $response = $this->actingAs($this->userWithRole('super_admin'))->postJson($this->generateUrl())->assertOk();
        $this->app['auth']->forgetGuards();

        $this->assertSame(5 * 60, $response->json('expires_in'));
        Carbon::setTestNow('2026-12-04 10:05:01');
        $this->consume($response->json('key'))->assertNotFound();
    }

    #[Test]
    public function the_permanent_demo_key_still_signs_in_and_stays_reusable_through_the_same_endpoint(): void
    {
        $this->store->update(['is_demo' => true]);
        $demoKey = $this->actingAs($this->userWithRole('super_admin'))
            ->postJson("/api/v1/admin/stores/{$this->store->id}/demo-link")
            ->assertOk()
            ->json('key');
        $this->app['auth']->forgetGuards();

        $this->consume($demoKey)->assertOk()->assertJsonPath('store_id', $this->store->id);
        $this->consume($demoKey)->assertOk()->assertJsonPath('store_id', $this->store->id);
    }

    #[Test]
    public function peeking_names_the_store_without_spending_the_one_time_key(): void
    {
        $key = $this->issueKey();

        $this->peek($key)->assertOk()->assertExactJson(['store_id' => $this->store->id, 'store_name' => 'Real Pharmacy']);
        $this->peek($key)->assertOk();
        $this->assertSame(0, $this->owner->tokens()->count());

        $this->consume($key)->assertOk();
        $this->peek($key)->assertNotFound()->assertJsonMissingPath('store_id');
    }

    #[Test]
    public function peeking_a_demo_key_names_the_demo_store_and_mints_no_token(): void
    {
        $this->store->update(['is_demo' => true]);
        $demoKey = $this->actingAs($this->userWithRole('super_admin'))
            ->postJson("/api/v1/admin/stores/{$this->store->id}/demo-link")
            ->json('key');
        $this->app['auth']->forgetGuards();

        $this->peek($demoKey)->assertOk()->assertJsonPath('store_id', $this->store->id);

        $this->assertSame(0, $this->owner->tokens()->count());
    }

    #[Test]
    public function peeking_unknown_expired_or_ownerless_keys_gives_the_same_404(): void
    {
        Carbon::setTestNow('2026-12-04 10:00:00');
        $expired = $this->issueKey();
        $ownerGone = $this->issueKey();
        $unknown = $this->peek('not-a-real-key')->assertNotFound()->json();

        Carbon::setTestNow('2026-12-04 10:30:01');
        $this->assertSame($unknown, $this->peek($expired)->assertNotFound()->json());

        Carbon::setTestNow('2026-12-04 10:00:01');
        $this->owner->delete();
        $this->assertSame($unknown, $this->peek($ownerGone)->assertNotFound()->json());
        $this->postJson('/api/v1/auth/demo-link/peek', [])->assertStatus(422);
    }

    #[Test]
    public function peeking_writes_no_activity_log_carrying_the_key(): void
    {
        $key = $this->issueKey();

        $this->peek($key)->assertOk();

        $this->assertStringNotContainsString($key, json_encode(ActivityLog::all()->toArray()));
    }

    private function peek(string $key)
    {
        return $this->postJson('/api/v1/auth/demo-link/peek', ['key' => $key]);
    }

    private function issueKey(): string
    {
        $key = $this->actingAs($this->userWithRole('super_admin'))->postJson($this->generateUrl())->assertOk()->json('key');
        $this->app['auth']->forgetGuards();

        return $key;
    }

    private function consume(string $key)
    {
        return $this->postJson('/api/v1/auth/demo-link/consume', ['key' => $key]);
    }

    private function generateUrl(): string
    {
        return "/api/v1/admin/stores/{$this->store->id}/onboarding-link";
    }

    private function userWithRole(string $roleSlug): User
    {
        $role = Role::where('slug', $roleSlug)->firstOrFail();

        return User::create([
            'first_name' => 'Admin',
            'last_name' => ucfirst($roleSlug),
            'email' => $roleSlug.'-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => $roleSlug,
            'role_id' => $role->id,
            'is_active' => true,
        ]);
    }
}
