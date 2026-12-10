<?php

namespace Tests\Feature;

use App\Models\PermissionGroup;
use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StripManageBillingMigrationTest extends TestCase
{
    use RefreshDatabase;

    private function group(Store $store, string $name, array $permissions): PermissionGroup
    {
        return PermissionGroup::create([
            'store_id' => $store->id, 'name' => $name, 'based_on_role' => 'admin',
            'is_default' => $name === 'Admin', 'permissions' => $permissions, '_version' => 3,
        ]);
    }

    public function test_it_strips_manage_billing_and_bumps_the_version_of_only_the_groups_that_held_it(): void
    {
        $owner = User::create([
            'first_name' => 'O', 'last_name' => 'W', 'email' => 'strip@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
        $store = Store::create(['user_id' => $owner->id, 'name' => 'Strip Store', 'device_id' => 'WEB-STRIP']);
        $admin = $this->group($store, 'Admin', ['manage_staff', 'manage_billing', 'factory_reset']);
        $copy = $this->group($store, 'Admin copy', ['manage_billing']);
        $cashier = $this->group($store, 'Cashier', ['process_sales']);

        (require database_path('migrations/2026_12_10_000001_strip_unused_manage_billing_from_permission_groups.php'))->up();

        $this->assertSame(['manage_staff', 'factory_reset'], $admin->fresh()->permissions);
        $this->assertSame(4, (int) $admin->fresh()->_version);
        $this->assertSame([], $copy->fresh()->permissions);
        $this->assertSame(['process_sales'], $cashier->fresh()->permissions);
        $this->assertSame(3, (int) $cashier->fresh()->_version);
    }
}
