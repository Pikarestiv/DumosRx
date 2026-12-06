<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Storefront\StorefrontCatalogService;
use App\Services\Storefront\StorefrontListingCap;
use App\Services\Storefront\StorefrontListingTrimmer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Concerns\BuildsStorefrontPlans;
use Tests\TestCase;

class StorefrontAddonsCapAndCatalogTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'storefront_entitlements.plans.starter.max_online_products' => 2,
            'storefront_entitlements.plans.pro.max_online_products' => 2,
        ]);
        SystemConfig::setVal('subscription_plans', [
            'tiers' => [
                'starter' => [
                    'features' => ['store_url' => true, 'cloud_sync' => true],
                    'limits' => ['stores' => -1],
                ],
                'pro' => [
                    'features' => ['store_url' => true, 'cloud_sync' => true],
                    'limits' => ['stores' => -1],
                ],
            ],
        ]);

        [$this->owner, $this->store] = $this->storefrontOwner('addons-cap', 'pro', ['store_type' => 'restaurant']);
        $this->storefrontRow($this->owner, $this->store)->forceFill(['owner_opted_in_at' => now()])->save();
        $this->withoutMiddleware();
    }

    private function product(string $name, ?bool $isAddon = false, bool $showOnline = true, ?Category $category = null): Product
    {
        return Product::create([
            'user_id' => $this->owner->id,
            'store_id' => $this->store->id,
            'category_id' => $category?->id,
            'name' => $name,
            'selling_price' => 1200,
            'is_active' => true,
            'show_online' => $showOnline,
            'track_stock' => false,
            'is_available' => true,
            'is_controlled' => false,
            'is_addon' => $isAddon,
            '_version' => 1,
        ]);
    }

    private function pushInsert(string $name, ?bool $isAddon, bool $showOnline = true): Product
    {
        $id = (string) Str::uuid();
        $this->actingAs($this->owner)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => [[
                'table_name' => 'products',
                'operation' => 'INSERT',
                'record_id' => $id,
                'payload' => [
                    'id' => $id,
                    'user_id' => $this->owner->id,
                    'store_id' => $this->store->id,
                    'name' => $name,
                    'selling_price' => 500,
                    'is_active' => 1,
                    'show_online' => $showOnline ? 1 : 0,
                    'is_addon' => $isAddon,
                    '_version' => 1,
                ],
            ]],
        ], ['X-Store-Id' => $this->store->id])->assertOk()->assertJsonCount(0, 'failed');

        return Product::findOrFail($id);
    }

    private function sell(Product $product, int $quantity): void
    {
        $sale = Sale::create([
            'cashier_id' => $this->owner->id,
            'store_id' => $this->store->id,
            'subtotal' => 1000,
            'total_amount' => 1000,
            'amount_paid' => 1000,
            'payment_method' => 'cash',
            'payment_status' => 'completed',
            'transaction_date' => now()->subDay(),
        ]);
        SaleItem::create([
            'sale_id' => $sale->id,
            'product_id' => $product->id,
            'quantity' => $quantity,
            'unit_price' => 1000,
            'total_price' => 1000 * $quantity,
        ]);
    }

    public function test_addons_do_not_consume_listing_cap_slots_or_have_show_online_withheld(): void
    {
        $this->product('Main Dish', false);
        $this->product('Legacy Dish', null);
        $this->product('Cheese', true);
        $this->product('Bacon', true);
        $this->product('Olives', true);

        $cap = app(StorefrontListingCap::class);
        $this->assertSame(2, $cap->listedCount($this->store->id));

        // Even at cap (2/2), pushing another add-on with show_online=true is not withheld.
        $pushedAddon = $this->pushInsert('Extra Sauce', true, true);
        $this->assertTrue($pushedAddon->show_online);
        $this->assertSame(2, $cap->listedCount($this->store->id));

        // Pushing a 3rd regular sellable dish at cap (2/2) is still withheld.
        $overflowDish = $this->pushInsert('Pasta', false, true);
        $this->assertFalse($overflowDish->show_online);
        $this->assertSame(2, $cap->listedCount($this->store->id));
    }

    public function test_trimmer_ignores_addons_when_trimming_excess_products_to_cap(): void
    {
        $this->owner->subscriptions()->update(['plan_name' => 'starter']);

        $popular = $this->product('Best Burger', false);
        $runnerUp = $this->product('Chicken Wrap', false);
        $unpopular = $this->product('Quiet Salad', false);
        $addonCheese = $this->product('Cheddar', true);
        $addonMayo = $this->product('Garlic Mayo', true);

        $this->sell($popular, 10);
        $this->sell($runnerUp, 5);

        $trimmed = app(StorefrontListingTrimmer::class)->trimToCap($this->store->fresh());

        $this->assertSame(1, $trimmed);
        $this->assertTrue($popular->fresh()->show_online);
        $this->assertTrue($runnerUp->fresh()->show_online);
        $this->assertFalse($unpopular->fresh()->show_online);
        $this->assertTrue($addonCheese->fresh()->show_online);
        $this->assertTrue($addonMayo->fresh()->show_online);
        $this->assertSame([$unpopular->id], DB::table('storefront_trimmed_listings')->pluck('product_id')->all());
    }

    public function test_storefront_catalog_excludes_addons_across_queries_and_public_endpoints(): void
    {
        $mains = Category::create(['user_id' => $this->owner->id, 'store_id' => $this->store->id, 'name' => 'Mains']);
        $extras = Category::create(['user_id' => $this->owner->id, 'store_id' => $this->store->id, 'name' => 'Extras']);

        $pizza = $this->product('Margherita Pizza', false, true, $mains);
        $sauce = $this->product('Pepperoni Sauce', true, true, $extras);
        $this->sell($sauce, 25);

        $catalog = app(StorefrontCatalogService::class);
        $this->assertSame([$pizza->id], $catalog->storeProducts($this->store)->pluck('id')->all());
        $this->assertSame([$pizza->id], $catalog->getLandingProducts($this->store)->pluck('id')->all());
        $this->assertSame([$pizza->id], $catalog->featuredProductIds($this->store));
        $this->assertSame([], $catalog->paginateProducts($this->store, search: 'Sauce')->pluck('id')->all());
        $this->assertSame([$pizza->id], $catalog->paginateProducts($this->store, ids: [$pizza->id, $sauce->id])->pluck('id')->all());

        $categories = $catalog->getStoreCategories($this->store);
        $this->assertSame(['Mains'], $categories->pluck('name')->all());

        $storefrontRes = $this->getJson("/api/v1/storefront/{$this->store->store_slug}");
        $storefrontRes->assertOk();
        $storefrontRes->assertJsonPath('product_count', 1);
        $storefrontRes->assertJsonCount(1, 'products');

        $productsRes = $this->getJson("/api/v1/storefront/{$this->store->store_slug}/products?q=Sauce");
        $productsRes->assertOk();
        $productsRes->assertJsonCount(0, 'data');

        $idsRes = $this->getJson("/api/v1/storefront/{$this->store->store_slug}/products?ids={$pizza->id},{$sauce->id}");
        $idsRes->assertOk();
        $idsRes->assertJsonCount(1, 'data');
        $idsRes->assertJsonPath('data.0.id', $pizza->id);
    }

    public function test_unmarking_is_addon_enforces_listing_cap_on_existing_listed_product(): void
    {
        $this->product('Burger', false, true);
        $this->product('Fries', false, true);
        $cheese = $this->product('Cheddar', true, true);

        $this->actingAs($this->owner)->postJson('/api/v1/app/sync/push', [
            'changes' => [[
                'table_name' => 'products',
                'operation' => 'UPDATE',
                'record_id' => $cheese->id,
                'payload' => [
                    'id' => $cheese->id,
                    'is_addon' => false,
                    'show_online' => 1,
                    '_version' => $cheese->_version,
                ],
            ]],
        ], ['X-Store-Id' => $this->store->id])->assertOk()->assertJsonCount(0, 'failed');

        $this->assertFalse($cheese->fresh()->is_addon);
        $this->assertFalse($cheese->fresh()->show_online);
    }
}
