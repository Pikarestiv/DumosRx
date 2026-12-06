<?php

namespace Tests\Feature\Admin;

use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AdminStoreProfileUpdateTest extends TestCase
{
    use RefreshDatabase;

    private function createSuperAdmin(): User
    {
        return User::create([
            'first_name' => 'Root',
            'last_name' => 'Admin',
            'email' => 'root-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'super_admin',
            'is_active' => true,
        ]);
    }

    private function createTargetStore(): array
    {
        $owner = User::create([
            'first_name' => 'Ada',
            'last_name' => 'Okafor',
            'email' => 'ada-'.uniqid().'@example.com',
            'phone' => '08012345678',
            'password' => bcrypt('password'),
            'role' => 'store_owner',
            'is_active' => true,
        ]);

        $store = Store::create([
            'user_id' => $owner->id,
            'name' => 'Old Pharmacy',
            'device_id' => 'DRX-TEST0001',
            'store_type' => 'pharmacy',
            'address' => '10 Old St',
            'location' => 'Lagos',
            'phone' => '08000000001',
            'email' => 'shop@example.com',
            'currency' => 'NGN',
            'timezone' => 'Africa/Lagos',
            'vat_percentage' => 7.5,
            'pcn_license' => 'PCN-001',
            'registration_number' => 'RC-001',
        ]);
        \Illuminate\Support\Facades\DB::table('stores')->where('id', $store->id)->update(['_version' => 3]);
        $store->refresh();

        return [$owner, $store];
    }

    public function test_super_admin_updates_store_profile_bumps_sync_version_and_logs_changed_diff(): void
    {
        $admin = $this->createSuperAdmin();
        [$owner, $store] = $this->createTargetStore();
        $store->update(['storefront_dirty_at' => null]);

        $response = $this->actingAs($admin)->putJson("/api/v1/admin/stores/{$store->id}", [
            'name' => '  Bistro Central  ',
            'store_type' => 'restaurant',
            'address' => '22 Marina Rd',
            'location' => 'Douala',
            'phone' => '08099990000',
            'email' => 'bistro@example.com',
            'currency' => 'xaf',
            'timezone' => 'Africa/Douala',
            'vat_percentage' => 19.25,
            'pcn_license' => '',
            'registration_number' => 'RC-999',
        ]);

        $response->assertStatus(200);
        $store->refresh();
        $this->assertSame('Bistro Central', $store->name);
        $this->assertSame('restaurant', $store->store_type);
        $this->assertSame('XAF', $store->currency);
        $this->assertSame('Africa/Douala', $store->timezone);
        $this->assertEquals(19.25, (float) $store->vat_percentage);
        $this->assertNull($store->pcn_license);
        $this->assertSame('RC-999', $store->registration_number);
        $this->assertSame(4, (int) $store->_version);
        $this->assertNotNull($store->storefront_dirty_at);

        $log = ActivityLog::where('store_id', $store->id)
            ->where('action', 'STORE_PROFILE_UPDATED')
            ->first();
        $this->assertNotNull($log);
        $this->assertSame('Old Pharmacy', $log->properties['name']['before']);
        $this->assertSame('Bistro Central', $log->properties['name']['after']);

        // Repeating unchanged payload writes no extra activity log and leaves _version alone.
        $this->actingAs($admin)->putJson("/api/v1/admin/stores/{$store->id}", [
            'name' => 'Bistro Central',
            'store_type' => 'restaurant',
        ])->assertStatus(200);
        $this->assertSame(1, ActivityLog::where('action', 'STORE_PROFILE_UPDATED')->count());
        $this->assertSame(4, (int) $store->fresh()->_version);

        // Store detail exposes owner first/last name for editing, and owner can be edited without role.
        $detail = $this->actingAs($admin)->getJson("/api/v1/admin/stores/{$store->id}")->assertStatus(200);
        $this->assertSame('Ada', $detail->json('owner.first_name'));
        $this->assertSame('Okafor', $detail->json('owner.last_name'));

        $this->actingAs($admin)->putJson("/api/v1/admin/users/{$owner->id}", [
            'first_name' => 'Adaobi',
            'phone' => '08077776666',
        ])->assertStatus(200);
        $this->assertSame('Adaobi', $owner->fresh()->first_name);
        $this->assertSame('store_owner', $owner->fresh()->role);
    }

    public function test_non_super_admin_cannot_update_store_profile(): void
    {
        [, $store] = $this->createTargetStore();
        $platformAdmin = User::create([
            'first_name' => 'Staff',
            'last_name' => 'Admin',
            'email' => 'plat-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'platform_admin',
            'is_active' => true,
        ]);

        $this->actingAs($platformAdmin)->putJson("/api/v1/admin/stores/{$store->id}", [
            'name' => 'Hijacked',
        ])->assertStatus(403);
    }

    public function test_prohibited_and_invalid_store_profile_fields_are_rejected(): void
    {
        $admin = $this->createSuperAdmin();
        [, $store] = $this->createTargetStore();

        $this->actingAs($admin)->putJson("/api/v1/admin/stores/{$store->id}", [
            'store_type' => 'spaceship',
            'timezone' => 'Mars/Olympus',
            'vat_percentage' => 150,
            'status' => 'Suspended',
            'store_slug' => 'custom-slug',
        ])->assertStatus(422)->assertJsonValidationErrors([
            'store_type',
            'timezone',
            'vat_percentage',
            'status',
            'store_slug',
        ]);
    }

    public function test_super_admin_can_clear_vat_percentage_and_missing_store_returns_404(): void
    {
        $admin = $this->createSuperAdmin();
        [, $store] = $this->createTargetStore();

        $this->actingAs($admin)
            ->putJson('/api/v1/admin/stores/00000000-0000-0000-0000-000000000000', ['name' => 'Ghost Store'])
            ->assertStatus(404);

        $this->actingAs($admin)
            ->putJson("/api/v1/admin/stores/{$store->id}", ['vat_percentage' => null])
            ->assertStatus(200);

        $this->assertSame(0.0, (float) $store->fresh()->vat_percentage);
    }
}
