<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class SyncPullBeforeDeviceMigrationTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::create([
            'first_name' => 'Owner', 'last_name' => 'User', 'email' => 'owner@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'admin',
        ]);
        $store = Store::create([
            'user_id' => $this->owner->id, 'name' => 'Phones', 'slug' => 'phones', 'device_id' => 'WEB-PHONES',
        ]);
        $this->owner->update(['store_id' => $store->id]);
        SystemConfig::setVal('subscription_plans', [
            'tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]],
        ]);
        $this->withoutMiddleware();
    }

    public function test_pull_still_serves_every_other_table_before_the_device_migration_has_run(): void
    {
        Schema::drop('inventory_units');

        $changes = $this->actingAs($this->owner)
            ->postJson('/api/v1/app/sync/pull', ['last_synced' => []], ['X-App-Version' => '9.9.9'])
            ->assertOk()
            ->json('changes');

        $this->assertArrayNotHasKey('inventory_units', $changes);
        $this->assertArrayHasKey('products', $changes);
    }

    public function test_pull_serves_devices_once_the_migration_has_run(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/api/v1/app/sync/pull', ['last_synced' => []], ['X-App-Version' => '9.9.9'])
            ->assertOk()
            ->assertJsonStructure(['changes' => ['inventory_units']]);
    }
}
