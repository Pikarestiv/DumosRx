<?php

namespace Tests\Feature\Admin;

use App\Models\Role;
use App\Models\Store;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreDemoLinkTest extends TestCase
{
    use RefreshDatabase;

    protected User $owner;

    protected Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);

        $this->owner = User::create([
            'first_name' => 'Demo',
            'last_name' => 'Owner',
            'email' => 'demo-owner@example.com',
            'password' => bcrypt('password'),
            'role' => 'store_owner',
            'is_active' => true,
            'email_verified_at' => now(),
        ]);

        $this->store = Store::create([
            'user_id' => $this->owner->id,
            'name' => 'Demo Pharmacy',
            'store_slug' => 'demo-pharmacy',
            'device_id' => 'DRX-DEMO',
            'status' => 'Active',
            'is_demo' => true,
        ]);
    }

    #[Test]
    public function generating_a_link_is_idempotent_and_logged(): void
    {
        $admin = $this->userWithRole('super_admin');

        $first = $this->actingAs($admin)->postJson($this->generateUrl())->assertOk()->json('key');
        $second = $this->actingAs($admin)->postJson($this->generateUrl())->assertOk()->json('key');

        $this->assertSame(48, strlen($first));
        $this->assertSame($first, $second);
        $this->assertSame($first, $this->store->fresh()->demo_access_key);
        $this->assertDatabaseHas('activity_logs', ['user_id' => $admin->id, 'store_id' => $this->store->id, 'action' => 'ADMIN_DEMO_LINK_ISSUED']);
    }

    #[Test]
    public function every_fetch_of_the_existing_link_writes_its_own_audit_row_without_the_key(): void
    {
        $admin = $this->userWithRole('super_admin');

        $key = $this->actingAs($admin)->postJson($this->generateUrl())->json('key');
        $this->actingAs($admin)->postJson($this->generateUrl())->assertOk();

        $logs = \App\Models\ActivityLog::where('action', 'ADMIN_DEMO_LINK_ISSUED')->orderBy('id')->get();
        $this->assertCount(2, $logs);
        $this->assertSame([$admin->id, $admin->id], $logs->pluck('user_id')->all());
        $this->assertSame([$this->store->id, $this->store->id], $logs->pluck('store_id')->all());
        $this->assertStringContainsString('copied', $logs[1]->description);
        $this->assertStringNotContainsString($key, json_encode($logs->toArray()));
    }

    #[Test]
    public function regenerating_rotates_the_key_and_retires_the_old_one(): void
    {
        $admin = $this->userWithRole('super_admin');
        $old = $this->actingAs($admin)->postJson($this->generateUrl())->json('key');

        $new = $this->actingAs($admin)->postJson($this->generateUrl(), ['regenerate' => true])->assertOk()->json('key');

        $this->assertNotSame($old, $new);
        $this->app['auth']->forgetGuards();
        $this->consume($old)->assertNotFound();
        $this->consume($new)->assertOk();
    }

    #[Test]
    public function a_non_demo_store_cannot_get_a_link(): void
    {
        $this->store->update(['is_demo' => false]);

        $this->actingAs($this->userWithRole('super_admin'))->postJson($this->generateUrl())->assertStatus(422);

        $this->assertNull($this->store->fresh()->demo_access_key);
    }

    #[Test]
    public function generating_requires_the_impersonate_store_permission(): void
    {
        $this->actingAs($this->userWithRole('agent'))->postJson($this->generateUrl())->assertForbidden();
        $this->app['auth']->forgetGuards();
        $this->postJson($this->generateUrl())->assertUnauthorized();

        $this->assertNull($this->store->fresh()->demo_access_key);
    }

    #[Test]
    public function the_eleventh_demo_link_request_in_a_minute_from_one_admin_is_rate_limited(): void
    {
        $admin = $this->userWithRole('super_admin');

        for ($i = 0; $i < 10; $i++) {
            $this->actingAs($admin)->postJson($this->generateUrl())->assertOk();
        }

        $this->actingAs($admin)->postJson($this->generateUrl())->assertStatus(429);
        $this->assertSame(10, \App\Models\ActivityLog::where('action', 'ADMIN_DEMO_LINK_ISSUED')->count());
        $this->actingAs($this->userWithRole('super_admin'))->postJson($this->generateUrl())->assertOk();
    }

    #[Test]
    public function consuming_signs_in_as_the_owner_and_the_token_authenticates(): void
    {
        $key = $this->issueKey();

        $response = $this->withHeaders(['X-Device-Id' => 'DRX-DEMOBROWSER'])->consume($key)->assertOk();

        $this->assertSame($this->owner->id, $response->json('user.id'));
        $this->assertSame($this->store->id, $response->json('store_id'));
        $this->assertIsArray($response->json('user.effective_permissions'));
        $this->assertSame('DRX-DEMOBROWSER', $this->owner->tokens()->where('name', 'Demo Link Token')->value('device_id'));
        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', 'Bearer '.$response->json('token'))
            ->getJson('/api/v1/user')
            ->assertOk()
            ->assertJsonPath('id', $this->owner->id);
    }

    #[Test]
    public function the_link_is_reusable(): void
    {
        $key = $this->issueKey();

        $first = $this->consume($key)->assertOk()->json('token');
        $second = $this->consume($key)->assertOk()->json('token');

        $this->assertNotSame($first, $second);
    }

    #[Test]
    public function consuming_is_refused_once_the_store_is_no_longer_a_demo(): void
    {
        $key = $this->issueKey();
        $this->store->update(['is_demo' => false]);

        $this->consume($key)->assertNotFound()->assertJsonMissingPath('token');
    }

    #[Test]
    public function unknown_empty_or_missing_keys_are_refused(): void
    {
        $this->issueKey();

        $this->consume('not-a-real-key')->assertNotFound();
        $this->postJson('/api/v1/auth/demo-link/consume', ['key' => ''])->assertStatus(422);
        $this->postJson('/api/v1/auth/demo-link/consume', [])->assertStatus(422);
    }

    #[Test]
    public function the_key_never_leaves_the_server_in_store_serialisation(): void
    {
        $this->issueKey();

        $this->assertArrayNotHasKey('demo_access_key', $this->store->fresh()->toArray());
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

    #[Test]
    public function unticking_demo_deletes_the_key_so_ticking_it_again_does_not_revive_old_links(): void
    {
        $admin = $this->userWithRole('super_admin');
        $key = $this->actingAs($admin)->postJson($this->generateUrl())->assertOk()->json('key');

        $this->actingAs($admin)->postJson("/api/v1/admin/stores/{$this->store->id}/unmark-demo")->assertOk();
        $this->assertNull($this->store->fresh()->demo_access_key);

        $this->actingAs($admin)->postJson("/api/v1/admin/stores/{$this->store->id}/mark-demo")->assertOk();
        $this->postJson('/api/v1/auth/demo-link/consume', ['key' => $key])->assertNotFound();
    }

    private function generateUrl(): string
    {
        return "/api/v1/admin/stores/{$this->store->id}/demo-link";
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
