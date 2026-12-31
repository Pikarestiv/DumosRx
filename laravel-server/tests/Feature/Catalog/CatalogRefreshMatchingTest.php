<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogRefreshState;
use App\Models\Catalog\CatalogVariant;
use App\Models\Product;
use App\Models\Store;
use App\Models\User;
use App\Services\Catalog\CatalogObservationRefresher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use RuntimeException;
use Tests\TestCase;

class CatalogRefreshMatchingTest extends TestCase
{
    use RefreshDatabase;

    private function storeWith(string $slug, array $names): array
    {
        $owner = User::firstOrCreate(['email' => 'o@dumosrx.com'], ['first_name' => 'O', 'last_name' => 'A', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $store = Store::create(['user_id' => $owner->id, 'name' => $slug, 'store_slug' => $slug, 'device_id' => 'WEB-'.$slug]);

        return [$store, array_map(fn (string $name) => Product::create(['user_id' => $owner->id, 'store_id' => $store->id, 'name' => $name, 'strength' => '500mg', 'pack_size' => '12', 'selling_price' => 100, 'default_cost_price' => 50]), $names)];
    }

    private function observationId(Product $product): string
    {
        return CatalogObservation::where('store_product_id', $product->id)->value('id');
    }

    public function test_refresh_matches_only_changed_observations(): void
    {
        [, [$changed, $unchanged]] = $this->storeWith('a', ['Panadol 500mg', 'Amoxil 500mg']);
        [$gone, [$inGone]] = $this->storeWith('b', ['Calpol 500mg']);
        $refresher = app(CatalogObservationRefresher::class);

        $first = $refresher->refresh();

        $this->assertEqualsCanonicalizing(array_map(fn ($p) => $this->observationId($p), [$changed, $unchanged, $inGone]), $first->changedObservationIds);
        $this->assertSame(3, CatalogMatch::whereNotNull('variant_id')->count());

        CatalogMatch::whereKey($this->observationId($unchanged))->delete();
        CatalogMatch::whereKey($this->observationId($changed))->delete();
        Product::whereKey($changed->id)->update(['pack_size' => '24', 'updated_at' => now()->addMinute()]);
        $gone->delete();

        $second = $refresher->refresh();

        $this->assertEqualsCanonicalizing([$this->observationId($changed), $this->observationId($inGone)], $second->changedObservationIds);
        $this->assertNotNull(CatalogMatch::find($this->observationId($changed))?->variant_id);
        $this->assertNull(CatalogMatch::find($this->observationId($unchanged)));
        $this->assertSame([], $refresher->refresh(true)->changedObservationIds);
    }

    public function test_catalog_rebuild_command_refuses_when_flag_off(): void
    {
        [, [$product]] = $this->storeWith('a', ['Panadol 500mg']);
        app(CatalogObservationRefresher::class)->refresh();
        CatalogMatch::query()->delete();

        config(['catalog.refresh_enabled' => false]);
        $this->artisan('catalog:rebuild')->assertFailed();
        $this->assertSame(0, CatalogMatch::count());

        config(['catalog.refresh_enabled' => true]);
        $this->artisan('catalog:rebuild')->assertSuccessful();
        $this->assertNotNull(CatalogMatch::find($this->observationId($product))?->variant_id);
    }

    public function test_failed_matching_rolls_back_the_chunk_and_the_next_refresh_retries(): void
    {
        [$store, [$product]] = $this->storeWith('a', ['Panadol 500mg']);
        $failing = true;
        $fail = function () use (&$failing) {
            if ($failing) {
                throw new RuntimeException('matching failed');
            }
        };
        CatalogMatch::saving($fail);
        CatalogMatch::retrieved($fail);
        $refresher = app(CatalogObservationRefresher::class);

        $failed = $refresher->refresh();

        $this->assertSame(1, $failed->failedStores);
        $this->assertSame(0, CatalogObservation::count());
        $this->assertSame([0, 0], [CatalogProduct::count(), CatalogVariant::count()]);
        $this->assertNull(CatalogRefreshState::find($store->id)?->watermark_at);

        $failing = false;
        $retried = $refresher->refresh();

        $this->assertSame(0, $retried->failedStores);
        $this->assertNotNull(CatalogMatch::find($this->observationId($product))?->variant_id);
        $this->assertNotNull(CatalogRefreshState::find($store->id)->watermark_at);

        $failing = true;
        $store->delete();
        $this->assertSame(1, $refresher->refresh()->failedStores);
        $this->assertNull(CatalogObservation::sole()->removed_at);
        $failing = false;
        $this->assertSame(1, $refresher->refresh()->tombstoned);
        $this->assertNotNull(CatalogObservation::sole()->removed_at);
    }
}
