<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Settings > Branches derives Online / Offline from each row's last_sync_at, so the list must carry it. */
class StoreListSyncTimeTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_store_list_carries_each_branchs_last_sync_time(): void
    {
        $owner = User::create([
            'first_name' => 'O', 'last_name' => 'W', 'email' => 'list-sync@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ]);
        $synced = Store::create(['user_id' => $owner->id, 'name' => 'Main', 'device_id' => 'WEB-LS-1']);
        $synced->forceFill(['last_sync_at' => now()->subMinutes(5)])->save();
        Store::create(['user_id' => $owner->id, 'name' => 'Never', 'device_id' => 'WEB-LS-2']);

        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
        ]);
        $rows = collect($this->actingAs($owner)->getJson('/api/v1/stores')->assertOk()->json())->keyBy('name');

        $this->assertNotNull($rows['Main']['last_sync_at']);
        $this->assertTrue(now()->subMinutes(6)->lt($rows['Main']['last_sync_at']));
        $this->assertNull($rows['Never']['last_sync_at']);
    }
}
