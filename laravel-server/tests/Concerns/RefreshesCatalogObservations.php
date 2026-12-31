<?php

namespace Tests\Concerns;

use App\Models\Catalog\CatalogObservation;
use App\Models\Product;
use App\Models\Store;
use App\Models\User;
use App\Services\Catalog\CatalogObservationRefresher;

trait RefreshesCatalogObservations
{
    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        config(['catalog.refresh_enabled' => true]);
        $this->owner = User::create(['first_name' => 'Owner', 'last_name' => 'A', 'email' => 'owner@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'store_owner']);
    }

    private function store(string $slug): Store
    {
        return Store::create(['user_id' => $this->owner->id, 'name' => $slug, 'store_slug' => $slug, 'device_id' => 'WEB-'.$slug]);
    }

    private function product(Store $store, array $attributes = []): Product
    {
        return Product::create($attributes + [
            'user_id' => $this->owner->id,
            'store_id' => $store->id,
            'name' => 'Paracetamol 500mg',
            'strength' => '500mg',
            'barcode' => '6001234567890',
            'selling_price' => 150,
            'default_cost_price' => 90,
        ]);
    }

    private function refresh(bool $reconcile = false)
    {
        return app(CatalogObservationRefresher::class)->refresh($reconcile);
    }

    private function observation(Store $store, Product $product): ?CatalogObservation
    {
        return CatalogObservation::where('store_id', $store->id)->where('store_product_id', $product->id)->first();
    }
}
