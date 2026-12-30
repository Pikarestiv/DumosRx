<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\Role;
use App\Models\Store;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class AdminDemoSlugAuditTest extends TestCase
{
    use RefreshDatabase;

    private const SLUG = 'zq-leaky-slug-7731';

    protected Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);

        $owner = User::create([
            'first_name' => 'Demo', 'last_name' => 'Owner', 'email' => 'audit-owner@example.com',
            'password' => bcrypt('password'), 'role' => 'store_owner', 'is_active' => true, 'email_verified_at' => now(),
        ]);
        $this->store = Store::create([
            'user_id' => $owner->id, 'name' => 'Demo Pharmacy', 'device_id' => 'DRX-AUDIT', 'status' => 'Active', 'is_demo' => true,
        ]);
    }

    #[Test]
    public function setting_and_clearing_a_slug_leaves_it_out_of_every_activity_surface(): void
    {
        $setter = $this->userWithRole('platform_admin');
        $this->actingAs($setter)->postJson($this->linkUrl(), ['slug' => self::SLUG])->assertOk();
        $this->actingAs($setter)->postJson($this->linkUrl(), ['slug' => null])->assertOk();

        $rows = ActivityLog::where('action', 'ADMIN_DEMO_SLUG_CHANGED')->orderBy('id')->get();
        $this->assertSame([
            'Admin set the memorable demo link for Demo Pharmacy',
            'Admin cleared the memorable demo link for Demo Pharmacy',
        ], $rows->pluck('description')->all());
        $this->assertStringNotContainsString(self::SLUG, ActivityLog::all()->toJson());

        $viewer = $this->userWithRole('agent');
        $surfaces = [
            '/api/v1/admin/activity-logs',
            '/api/v1/admin/activity-feed',
            "/api/v1/admin/stores/{$this->store->id}/activity",
            "/api/v1/admin/stores/{$this->store->id}",
        ];
        foreach ($surfaces as $url) {
            $body = $this->actingAs($viewer)->getJson($url)->assertOk()->getContent();
            $this->assertStringContainsString('memorable demo link', $body, "{$url} serves the slug change rows");
            $this->assertStringNotContainsString(self::SLUG, $body, $url);
        }

        $this->store->forceFill(['demo_slug' => self::SLUG])->save();
        $export = $this->actingAs($this->userWithRole('super_admin'))->getJson('/api/v1/admin/stores/export')->assertOk()->getContent();
        $this->assertStringContainsString('Demo Pharmacy', $export);
        $this->assertStringNotContainsString(self::SLUG, $export);
    }

    #[Test]
    public function reading_the_slug_writes_one_audit_row_without_it(): void
    {
        $this->store->forceFill(['demo_slug' => self::SLUG])->save();
        $admin = $this->userWithRole('platform_admin');

        $this->actingAs($admin)->getJson($this->linkUrl())->assertOk()->assertExactJson(['slug' => self::SLUG]);

        $rows = ActivityLog::where('action', 'ADMIN_DEMO_SLUG_VIEWED')->get();
        $this->assertCount(1, $rows);
        $this->assertSame($admin->id, $rows[0]->user_id);
        $this->assertSame($this->store->id, $rows[0]->store_id);
        $this->assertSame('Admin viewed the memorable demo link for Demo Pharmacy', $rows[0]->description);
        $this->assertStringNotContainsString(self::SLUG, $rows->toJson());
        $this->assertNotContains('ADMIN_DEMO_SLUG_VIEWED', ActivityLog::withoutAdminOnlyActions()->pluck('action')->all());
    }

    #[Test]
    public function a_refused_read_writes_no_audit_row(): void
    {
        $this->actingAs($this->userWithRole('agent'))->getJson($this->linkUrl())->assertForbidden();

        $this->store->update(['is_demo' => false]);
        $this->actingAs($this->userWithRole('platform_admin'))->getJson($this->linkUrl())->assertStatus(422);

        $this->assertSame(0, ActivityLog::where('action', 'ADMIN_DEMO_SLUG_VIEWED')->count());
    }

    private function linkUrl(): string
    {
        return "/api/v1/admin/stores/{$this->store->id}/demo-link";
    }

    private function userWithRole(string $roleSlug): User
    {
        $role = Role::where('slug', $roleSlug)->firstOrFail();

        return User::create([
            'first_name' => 'Admin', 'last_name' => ucfirst($roleSlug), 'email' => $roleSlug.'-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'), 'role' => $roleSlug, 'role_id' => $role->id, 'is_active' => true,
        ]);
    }
}
