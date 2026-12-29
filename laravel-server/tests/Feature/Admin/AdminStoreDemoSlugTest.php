<?php

namespace Tests\Feature\Admin;

use App\Models\Role;
use App\Models\Store;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminStoreDemoSlugTest extends TestCase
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
            'email' => 'slug-owner@example.com',
            'password' => bcrypt('password'),
            'role' => 'store_owner',
            'is_active' => true,
            'email_verified_at' => now(),
        ]);

        $this->store = Store::create([
            'user_id' => $this->owner->id,
            'name' => 'Demo Pharmacy',
            'device_id' => 'DRX-SLUG',
            'status' => 'Active',
            'is_demo' => true,
        ]);
    }

    #[Test]
    public function an_admin_sets_a_slug_that_then_signs_in_as_the_owner(): void
    {
        $admin = $this->userWithRole('super_admin');

        $this->actingAs($admin)->postJson($this->linkUrl(), ['slug' => 'demo-pharmacy'])
            ->assertOk()
            ->assertJsonPath('slug', 'demo-pharmacy');
        $this->app['auth']->forgetGuards();

        $this->assertDatabaseHas('activity_logs', ['user_id' => $admin->id, 'store_id' => $this->store->id, 'action' => 'ADMIN_DEMO_SLUG_CHANGED']);
        $this->postJson('/api/v1/auth/demo-link/peek', ['slug' => 'demo-pharmacy'])
            ->assertOk()
            ->assertJsonPath('store_name', 'Demo Pharmacy');
        $session = $this->withHeaders(['X-Device-Id' => 'DRX-SLUGBROWSER'])->consumeSlug('demo-pharmacy')->assertOk();
        $this->assertSame($this->owner->id, $session->json('user.id'));
        $this->assertSame($this->store->id, $session->json('store_id'));
        $this->assertSame('DRX-SLUGBROWSER', $this->owner->tokens()->where('name', 'Demo Link Token')->value('device_id'));
    }

    #[Test]
    public function a_slug_is_refused_with_the_uniform_404_in_production_while_the_key_still_works(): void
    {
        $key = $this->actingAs($this->userWithRole('super_admin'))->postJson($this->linkUrl(), ['slug' => 'demo-pharmacy'])->json('key');
        $this->app['auth']->forgetGuards();
        $this->app['env'] = 'production';

        $slugMiss = $this->consumeSlug('demo-pharmacy')->assertNotFound()->assertJsonMissingPath('token');
        $unknownKey = $this->postJson('/api/v1/auth/demo-link/consume', ['key' => 'not-a-real-key'])->assertNotFound();
        $this->assertSame($unknownKey->json(), $slugMiss->json());
        $this->postJson('/api/v1/auth/demo-link/peek', ['slug' => 'demo-pharmacy'])->assertNotFound();
        $this->postJson('/api/v1/auth/demo-link/consume', ['key' => $key])->assertOk();
    }

    #[Test]
    public function setting_a_slug_is_refused_in_production(): void
    {
        $this->app['env'] = 'production';

        $this->actingAs($this->userWithRole('super_admin'))->postJson($this->linkUrl(), ['slug' => 'demo-pharmacy'])
            ->assertStatus(422);

        $this->assertNull($this->store->fresh()->demo_slug);
    }

    #[Test]
    public function unknown_slugs_non_demo_stores_and_ownerless_stores_all_get_the_same_404(): void
    {
        $this->store->forceFill(['demo_slug' => 'demo-pharmacy'])->save();
        $goneOwner = User::create(['first_name' => 'Gone', 'last_name' => 'Owner', 'email' => 'gone@example.com', 'password' => bcrypt('password'), 'role' => 'store_owner']);
        $ownerless = Store::create(['user_id' => $goneOwner->id, 'name' => 'Ownerless', 'device_id' => 'DRX-NOOWNER', 'is_demo' => true]);
        $ownerless->forceFill(['demo_slug' => 'no-owner'])->save();
        $goneOwner->delete();
        $real = Store::create(['user_id' => $this->owner->id, 'name' => 'Real', 'device_id' => 'DRX-REAL', 'is_demo' => false]);
        $real->forceFill(['demo_slug' => 'real-store'])->save();

        $expected = $this->consumeSlug('nobody-here')->assertNotFound()->json();
        $this->assertSame($expected, $this->consumeSlug('no-owner')->assertNotFound()->json());
        $this->assertSame($expected, $this->consumeSlug('real-store')->assertNotFound()->json());
        $this->postJson('/api/v1/auth/demo-link/peek', ['slug' => 'real-store'])->assertNotFound();
        $this->assertSame(0, $this->owner->tokens()->count());
    }

    #[Test]
    public function the_slug_path_is_throttled_to_ten_requests_a_minute_per_ip(): void
    {
        for ($attempt = 0; $attempt < 10; $attempt++) {
            $this->consumeSlug("guess-{$attempt}")->assertNotFound();
        }

        $this->consumeSlug('guess-eleven')->assertStatus(429);
        $this->postJson('/api/v1/auth/demo-link/consume', ['key' => 'not-a-real-key'])->assertNotFound();
    }

    #[Test]
    public function slug_format_and_uniqueness_are_validated(): void
    {
        $admin = $this->userWithRole('super_admin');
        $other = Store::create(['user_id' => $this->owner->id, 'name' => 'Other Demo', 'device_id' => 'DRX-OTHER', 'is_demo' => true]);
        $this->actingAs($admin)->postJson("/api/v1/admin/stores/{$other->id}/demo-link", ['slug' => 'taken-slug'])->assertOk();

        foreach (['Demo-Pharmacy', 'ab', 'has space', '-leading', 'trailing-', 'double--hyphen', str_repeat('a', 41), 'taken-slug'] as $bad) {
            $this->actingAs($admin)->postJson($this->linkUrl(), ['slug' => $bad])->assertStatus(422)->assertJsonValidationErrors('slug');
        }

        $this->assertNull($this->store->fresh()->demo_slug);
        $this->actingAs($admin)->postJson("/api/v1/admin/stores/{$other->id}/demo-link", ['slug' => 'taken-slug'])->assertOk();
    }

    #[Test]
    public function clearing_the_slug_retires_it_and_regenerating_the_key_keeps_it(): void
    {
        $admin = $this->userWithRole('super_admin');
        $this->actingAs($admin)->postJson($this->linkUrl(), ['slug' => 'demo-pharmacy'])->assertOk();

        $this->actingAs($admin)->postJson($this->linkUrl(), ['regenerate' => true])->assertOk()->assertJsonPath('slug', 'demo-pharmacy');
        $this->assertSame('demo-pharmacy', $this->store->fresh()->demo_slug);

        $this->actingAs($admin)->postJson($this->linkUrl(), ['slug' => ''])->assertOk()->assertJsonPath('slug', null);
        $this->app['auth']->forgetGuards();
        $this->consumeSlug('demo-pharmacy')->assertNotFound();
    }

    #[Test]
    public function setting_a_slug_requires_impersonate_store_and_a_demo_store(): void
    {
        $this->actingAs($this->userWithRole('agent'))->postJson($this->linkUrl(), ['slug' => 'demo-pharmacy'])->assertForbidden();

        $this->store->update(['is_demo' => false]);
        $this->actingAs($this->userWithRole('super_admin'))->postJson($this->linkUrl(), ['slug' => 'demo-pharmacy'])->assertStatus(422);

        $this->assertNull($this->store->fresh()->demo_slug);
    }

    #[Test]
    public function the_store_list_never_carries_the_slug_even_to_a_super_admin(): void
    {
        $this->store->forceFill(['demo_slug' => 'demo-pharmacy'])->save();

        foreach (['agent', 'super_admin'] as $role) {
            $rows = $this->actingAs($this->userWithRole($role))->getJson('/api/v1/admin/stores')->assertOk()->json('data');
            $row = collect($rows)->firstWhere('id', $this->store->id);
            $this->assertNotNull($row, "{$role} sees the store");
            $this->assertArrayNotHasKey('demo_slug', $row);
            $this->assertStringNotContainsString('demo-pharmacy', json_encode($rows));
        }
    }

    #[Test]
    public function reading_the_slug_needs_impersonate_store_and_issues_no_key(): void
    {
        $this->store->forceFill(['demo_slug' => 'demo-pharmacy'])->save();

        $this->actingAs($this->userWithRole('agent'))->getJson($this->linkUrl())->assertForbidden()->assertJsonMissingPath('slug');
        $this->actingAs($this->userWithRole('platform_admin'))->getJson($this->linkUrl())
            ->assertOk()
            ->assertExactJson(['slug' => 'demo-pharmacy']);

        $this->assertNull($this->store->fresh()->demo_access_key);
        $this->assertDatabaseMissing('activity_logs', ['store_id' => $this->store->id, 'action' => 'ADMIN_DEMO_LINK_ISSUED']);
    }

    #[Test]
    public function reading_the_slug_of_a_store_without_one_or_a_non_demo_store(): void
    {
        $admin = $this->userWithRole('super_admin');
        $this->actingAs($admin)->getJson($this->linkUrl())->assertOk()->assertExactJson(['slug' => null]);

        $this->store->update(['is_demo' => false]);
        $this->actingAs($admin)->getJson($this->linkUrl())->assertStatus(422);
        $this->actingAs($admin)->getJson('/api/v1/admin/stores/00000000-0000-0000-0000-000000000000/demo-link')->assertNotFound();
    }

    #[Test]
    public function unticking_demo_clears_the_slug(): void
    {
        $admin = $this->userWithRole('super_admin');
        $this->actingAs($admin)->postJson($this->linkUrl(), ['slug' => 'demo-pharmacy'])->assertOk();

        $this->actingAs($admin)->postJson("/api/v1/admin/stores/{$this->store->id}/unmark-demo")->assertOk();

        $this->assertNull($this->store->fresh()->demo_slug);
    }

    #[Test]
    public function the_slug_never_reaches_a_till_through_sync(): void
    {
        $this->store->forceFill(['demo_slug' => 'demo-pharmacy'])->save();
        $this->owner->update(['store_id' => $this->store->id]);
        \App\Models\SystemConfig::setVal('subscription_plans', [
            'tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]],
        ]);

        $pulled = $this->actingAs($this->owner)->postJson('/api/v1/app/sync/pull', ['last_synced' => []])->assertOk()->json('changes.stores');
        $this->assertNotEmpty($pulled);
        foreach ($pulled as $row) {
            $this->assertArrayNotHasKey('demo_slug', $row);
        }

        $this->actingAs($this->owner)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [[
                'table_name' => 'stores',
                'operation' => 'UPDATE',
                'record_id' => $this->store->id,
                'payload' => ['id' => $this->store->id, '_version' => 1, 'demo_slug' => 'hijacked'],
            ]],
        ])->assertOk();
        $this->assertSame('demo-pharmacy', $this->store->fresh()->demo_slug);
    }

    private function consumeSlug(string $slug)
    {
        return $this->postJson('/api/v1/auth/demo-link/consume', ['slug' => $slug]);
    }

    private function linkUrl(): string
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
