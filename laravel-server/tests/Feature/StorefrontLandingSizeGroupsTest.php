<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\StockBatch;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Storefront\StorefrontCatalogService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Concerns\BuildsStorefrontPlans;
use Tests\TestCase;

/** The home page's opt-in size grouping (GET /storefront/{slug}?group=sizes): featured items and product_count by dish. */
class StorefrontLandingSizeGroupsTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    private const URL = '/api/v1/storefront/bistro';

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        $this->grantEveryStorefrontEntitlementToEveryPlan();
        SystemConfig::setVal('subscription_plans', ['tiers' => ['enterprise' => ['features' => ['store_url' => true], 'limits' => ['stores' => -1]]]]);
        [$this->owner, $this->store] = $this->storefrontOwner('bistro', 'enterprise', ['store_type' => 'restaurant']);
        $this->withoutMiddleware([
            \App\Http\Middleware\CheckAccountStatus::class,
            \App\Http\Middleware\CheckPermission::class,
            \App\Http\Middleware\CheckSubscription::class,
            \App\Http\Middleware\EnsureEmailIsVerified::class,
            \Illuminate\Routing\Middleware\ThrottleRequests::class,
        ]);
    }

    private function product(string $name, array $attrs = [], ?Store $store = null): Product
    {
        return Product::create(array_merge([
            'id' => (string) Str::uuid(), 'name' => $name, 'selling_price' => 1000, 'is_active' => true,
            'show_online' => true, 'is_controlled' => false, 'track_stock' => false,
            'user_id' => $this->owner->id, 'store_id' => ($store ?? $this->store)->id,
        ], $attrs));
    }

    /** @return array<string, Product> */
    private function pizza(array $attrs = [], ?Store $store = null): array
    {
        $size = fn (string $label, int $price) => $this->product('Chilli Mixed Pizza', ['strength' => $label, 'selling_price' => $price, 'variant_group' => 'chilli mixed pizza', ...$attrs], $store);

        return ['Large' => $size('Large', 9000), 'Mini' => $size('Mini', 3000), 'Medium' => $size('Medium', 6000)];
    }

    private function sell(Product $product, int $units): void
    {
        $sale = Sale::create([
            'cashier_id' => $this->owner->id, 'store_id' => $this->store->id,
            'subtotal' => $units * 100, 'total_amount' => $units * 100, 'amount_paid' => $units * 100,
            'payment_method' => 'cash', 'payment_status' => 'completed', 'transaction_date' => now()->subDay(),
        ]);
        SaleItem::create(['sale_id' => $sale->id, 'product_id' => $product->id, 'quantity' => $units, 'unit_price' => 100, 'total_price' => $units * 100]);
    }

    private function stock(Product $product, float $quantity, string $batch = 'B'): void
    {
        StockBatch::create([
            'product_id' => $product->id, 'user_id' => $this->owner->id, 'store_id' => $this->store->id,
            'batch_number' => $batch.'-'.$product->id, 'quantity' => $quantity, 'cost_price' => 10, 'expiry_date' => now()->addYear(),
        ]);
    }

    /** @return array<int, string> */
    private function dishNames(int $limit): array
    {
        return app(StorefrontCatalogService::class)->getLandingDishes($this->store->fresh(), $limit)
            ->map(fn (Product $dish) => $dish->variant_group ?? $dish->name)->all();
    }

    public function test_without_the_flag_the_landing_payload_keeps_one_item_per_size_and_counts_sizes(): void
    {
        $this->pizza();
        $this->product('Jollof Rice');

        $res = $this->getJson(self::URL)->assertOk();

        $this->assertSame(4, $res->json('product_count'));
        $items = collect($res->json('products'));
        $this->assertCount(4, $items);
        $this->assertTrue($items->every(fn (array $item) => ! array_key_exists('sizes', $item)));
    }

    public function test_with_the_flag_each_dish_is_one_item_carrying_its_listed_sizes_and_the_count_is_by_dish(): void
    {
        $sizes = $this->pizza();
        $this->product('Chilli Mixed Pizza', ['strength' => 'Family', 'variant_group' => 'chilli mixed pizza', 'show_online' => false]);
        $this->product('Chilli Mixed Pizza', ['strength' => 'Party', 'variant_group' => 'chilli mixed pizza', 'is_controlled' => true]);
        $jollofA = $this->product('Jollof Rice');
        $jollofB = $this->product('Jollof Rice', ['selling_price' => 1500]);

        $res = $this->getJson(self::URL.'?group=sizes')->assertOk();

        $this->assertSame(3, $res->json('product_count'));
        $items = collect($res->json('products'))->keyBy('id');
        $this->assertCount(3, $items);
        $dish = $items->get($sizes['Mini']->id);
        $this->assertSame('chilli mixed pizza', $dish['variant_group']);
        $this->assertSame(['Mini', 'Medium', 'Large'], collect($dish['sizes'])->pluck('strength')->all());
        $this->assertSame([$sizes['Mini']->id, $sizes['Medium']->id, $sizes['Large']->id], collect($dish['sizes'])->pluck('id')->all());
        foreach ([$jollofA, $jollofB] as $standalone) {
            $this->assertNull($items->get($standalone->id)['variant_group']);
            $this->assertArrayNotHasKey('sizes', $items->get($standalone->id));
        }
    }

    public function test_the_featured_cap_counts_a_dish_once_and_never_cuts_its_sizes(): void
    {
        $sizes = $this->pizza();
        $apple = $this->product('Apple Juice');
        $this->product('Zobo');
        $this->sell($sizes['Large'], 40);
        $this->sell($apple, 30);
        $this->sell($sizes['Mini'], 20);

        $flat = app(StorefrontCatalogService::class)->getLandingProducts($this->store->fresh(), 2)->pluck('id')->all();
        $this->assertSame([$sizes['Large']->id, $apple->id], $flat);

        $dishes = app(StorefrontCatalogService::class)->getLandingDishes($this->store->fresh(), 2);
        $this->assertSame(['chilli mixed pizza', null], $dishes->pluck('variant_group')->all());
        $this->assertCount(3, $dishes->first()->getRelation('sizes'));
        $this->assertSame($apple->id, $dishes->last()->id);
    }

    public function test_a_dish_ranks_by_the_sales_of_all_its_sizes_together(): void
    {
        $sizes = $this->pizza();
        $apple = $this->product('Apple Juice');
        $this->sell($apple, 50);
        $this->sell($sizes['Mini'], 30);
        $this->sell($sizes['Large'], 30);

        $this->assertSame(['chilli mixed pizza', 'Apple Juice'], $this->dishNames(10));
    }

    public function test_a_dish_with_any_size_in_stock_ranks_before_a_sold_out_best_seller(): void
    {
        $sizes = $this->pizza(['track_stock' => true]);
        $apple = $this->product('Apple Juice', ['track_stock' => true]);
        $this->sell($apple, 50);
        $this->stock($sizes['Large'], 2);

        $this->assertSame(['chilli mixed pizza', 'Apple Juice'], $this->dishNames(10));
    }

    public function test_featured_ids_for_the_nightly_refresh_count_dishes(): void
    {
        $sizes = $this->pizza();
        foreach (range(1, 8) as $i) {
            $this->product("Side {$i}");
        }

        $ids = app(StorefrontCatalogService::class)->featuredProductIds($this->store->fresh());

        $this->assertCount(StorefrontCatalogService::FEATURED_PRODUCT_COUNT, $ids);
        $this->assertSame($sizes['Mini']->id, $ids[0]);
        $this->assertNotContains($sizes['Large']->id, $ids);
    }

    public function test_a_branch_lists_only_its_own_sizes_of_a_dish(): void
    {
        $branch = Store::create([
            'user_id' => $this->owner->id, 'name' => 'Bistro Lekki', 'store_slug' => 'bistro-lekki',
            'device_id' => 'DEV-bistro-lekki', 'status' => 'Active', 'online_store_enabled' => true,
        ]);
        $this->pizza();
        $lekki = $this->product('Chilli Mixed Pizza', ['strength' => 'Large', 'selling_price' => 9500, 'variant_group' => 'chilli mixed pizza'], $branch);
        $shared = $this->product('Chilli Mixed Pizza', ['strength' => 'Mini', 'selling_price' => 3000, 'variant_group' => 'chilli mixed pizza', 'store_id' => null]);

        $res = $this->getJson(self::URL.'?group=sizes&branch='.$branch->id)->assertOk();

        $this->assertSame($branch->id, $res->json('store.id'));
        $this->assertSame(1, $res->json('product_count'));
        $this->assertSame([$shared->id, $lekki->id], collect($res->json('products.0.sizes'))->pluck('id')->all());
    }

    public function test_without_size_groups_the_dish_ranking_matches_the_flat_ranking(): void
    {
        $products = collect(['Akara', 'Boli', 'Chin Chin', 'Dodo', 'Ewa'])->map(fn (string $name) => $this->product($name, ['track_stock' => true]));
        $this->sell($products[3], 40);
        $this->sell($products[1], 25);
        $this->sell($products[4], 25);
        $this->stock($products[3], 5);
        $this->stock($products[0], 5);
        $this->stock($products[0], 2, 'C');

        $catalog = app(StorefrontCatalogService::class);
        $flat = $catalog->getLandingProducts($this->store->fresh())->pluck('id')->all();

        $this->assertSame([$products[3]->id, $products[0]->id, $products[1]->id, $products[4]->id, $products[2]->id], $flat);
        $this->assertSame($flat, $catalog->getLandingDishes($this->store->fresh())->pluck('id')->all());
    }

    public function test_a_sold_size_with_several_stock_batches_does_not_inflate_its_dish_score(): void
    {
        $sizes = $this->pizza(['track_stock' => true]);
        $apple = $this->product('Apple Juice', ['track_stock' => true]);
        $this->sell($apple, 50);
        $this->sell($sizes['Mini'], 30);
        $this->stock($apple, 5);
        $this->stock($sizes['Mini'], 3);
        $this->stock($sizes['Mini'], 4, 'C');

        $dishes = app(StorefrontCatalogService::class)->getLandingDishes($this->store->fresh());

        $this->assertSame(['Apple Juice', 'chilli mixed pizza'], $dishes->map(fn (Product $dish) => $dish->variant_group ?? $dish->name)->all());
        $this->assertEquals(7, $dishes->last()->getRelation('sizes')->firstWhere('id', $sizes['Mini']->id)->stock_quantity);
    }

    public function test_the_landing_request_reads_the_sales_aggregates_no_more_often_than_the_flat_list(): void
    {
        $this->pizza();
        $catalog = app(StorefrontCatalogService::class);
        $count = 0;
        DB::listen(function ($query) use (&$count) {
            $count += substr_count($query->sql, 'from "sale_items"');
        });
        $reads = function (callable $run) use (&$count): int {
            $count = 0;
            $run();

            return $count;
        };

        $flat = $reads(fn () => $catalog->getLandingProducts($this->store->fresh()));
        $grouped = $reads(fn () => $catalog->getLandingDishes($this->store->fresh()));

        $this->assertSame(2, $flat);
        $this->assertSame($flat, $grouped);
    }

    public function test_sizes_that_tie_on_price_label_and_name_are_ordered_by_id(): void
    {
        $later = $this->product('Zobo', ['id' => 'ffffffff-0000-0000-0000-000000000000', 'strength' => 'Cup', 'variant_group' => 'zobo']);
        $earlier = $this->product('Zobo', ['id' => '00000000-0000-0000-0000-000000000000', 'strength' => 'Cup', 'variant_group' => 'zobo']);

        $dish = app(StorefrontCatalogService::class)->getLandingDishes($this->store->fresh())->first();

        $this->assertSame($earlier->id, $dish->id);
        $this->assertSame([$earlier->id, $later->id], $dish->getRelation('sizes')->pluck('id')->all());
    }
}
