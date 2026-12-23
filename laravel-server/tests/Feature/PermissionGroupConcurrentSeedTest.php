<?php

namespace Tests\Feature;

use App\Models\PermissionGroup;
use App\Models\Store;
use App\Models\User;
use App\Services\PermissionGroupSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class PermissionGroupConcurrentSeedTest extends TestCase
{
    use RefreshDatabase;

    public function test_seeding_finishes_when_another_till_inserted_the_same_default_group_first(): void
    {
        $owner = User::create(['first_name' => 'Seed', 'last_name' => 'Owner', 'email' => 'seed-race@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'store_owner']);
        $store = Store::create(['user_id' => $owner->id, 'name' => 'Seed', 'device_id' => 'WEB-SEED']);
        $cashier = User::create(['first_name' => 'C', 'last_name' => 'C', 'email' => 'seed-cashier@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'sales_staff', 'store_id' => $store->id]);
        $raced = false;
        PermissionGroup::creating(function (PermissionGroup $group) use (&$raced) {
            if (! $raced) {
                $raced = true;
                DB::table('permission_groups')->insert(['id' => $group->id, 'store_id' => $group->store_id, 'name' => $group->name, 'based_on_role' => $group->based_on_role, 'is_default' => true, 'permissions' => '[]', 'created_at' => now(), 'updated_at' => now()]);
            }
        });

        PermissionGroupSeeder::ensureSeeded($store);

        $this->assertTrue($raced);
        $this->assertNotNull($store->refresh()->permission_groups_seeded_at);
        $this->assertSame(5, PermissionGroup::where('store_id', $store->id)->count());
        $this->assertNotNull($cashier->refresh()->permission_group_id);
    }
}
