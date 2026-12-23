<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogRefreshState;
use App\Models\Store;
use App\Models\User;
use App\Services\Admin\AdminStoreDeletionService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\RefreshDatabaseState;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class CatalogStorePurgeTest extends TestCase
{
    use RefreshDatabase {
        beginDatabaseTransaction as beginRefreshTransaction;
    }

    public function beginDatabaseTransaction()
    {
        DB::statement('PRAGMA foreign_keys = OFF');
        $this->beginRefreshTransaction();
        $this->beforeApplicationDestroyed(fn () => RefreshDatabaseState::$inMemoryConnections['sqlite']->exec('PRAGMA foreign_keys = ON'));
    }

    private function store(string $slug, User $owner): Store
    {
        return Store::create(['user_id' => $owner->id, 'name' => $slug, 'store_slug' => $slug, 'device_id' => 'WEB-'.$slug]);
    }

    private function observe(Store $store): CatalogObservation
    {
        $observation = CatalogObservation::create([
            'store_id' => $store->id, 'store_product_id' => (string) Str::uuid(), 'name' => 'Item',
            'fingerprint' => str_repeat('a', 64), 'observed_at' => now(),
        ]);
        CatalogMatch::create(['observation_id' => $observation->id, 'confidence' => 'none']);
        CatalogRefreshState::updateOrCreate(['store_id' => $store->id], ['watermark_at' => now()]);

        return $observation;
    }

    public function test_purging_a_store_erases_its_observations_matches_and_state_only(): void
    {
        $admin = User::create(['first_name' => 'S', 'last_name' => 'A', 'email' => 'sa@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'super_admin']);
        $ownerA = User::create(['first_name' => 'A', 'last_name' => 'O', 'email' => 'a@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'store_owner']);
        $ownerB = User::create(['first_name' => 'B', 'last_name' => 'O', 'email' => 'b@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'store_owner']);
        $purged = $this->store('purged', $ownerA);
        $other = $this->store('other', $ownerB);
        $this->observe($purged);
        $this->observe($purged);
        $kept = $this->observe($other);
        $decision = CatalogDecision::create(['type' => 'same', 'target' => ['a' => 1]]);
        DB::table('catalog_products')->insert(['id' => (string) Str::uuid(), 'identity_key' => str_repeat('b', 64), 'created_at' => now(), 'updated_at' => now()]);

        app(AdminStoreDeletionService::class)->purgeStore($purged->id, $admin);

        $this->assertSame(0, CatalogObservation::where('store_id', $purged->id)->count());
        $this->assertSame(0, CatalogRefreshState::where('store_id', $purged->id)->count());
        $this->assertSame(1, CatalogMatch::count());
        $this->assertSame($kept->id, CatalogMatch::first()->observation_id);
        $this->assertSame(1, CatalogObservation::where('store_id', $other->id)->count());
        $this->assertNotNull(CatalogRefreshState::find($other->id));
        $this->assertNotNull(CatalogDecision::find($decision->id));
        $this->assertSame(1, DB::table('catalog_products')->count());
    }
}
