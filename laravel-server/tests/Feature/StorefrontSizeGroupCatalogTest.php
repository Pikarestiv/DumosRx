<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\ProductAddon;
use App\Models\StockBatch;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\Concerns\BuildsStorefrontPlans;
use Tests\TestCase;

/** The catalog's opt-in size grouping (?group=sizes): one item per dish, sizes nested, pages and counts by dish. */
class StorefrontSizeGroupCatalogTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    private const URL = '/api/v1/storefront/bistro/products';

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

    private function product(string $name, array $attrs = []): Product
    {
        return Product::create(array_merge([
            'id' => (string) Str::uuid(), 'name' => $name, 'selling_price' => 1000, 'is_active' => true,
            'show_online' => true, 'is_controlled' => false, 'track_stock' => false,
            'user_id' => $this->owner->id, 'store_id' => $this->store->id,
        ], $attrs));
    }

    /** @return array<string, Product> */
    private function pizza(array $attrs = []): array
    {
        return [
            'Large' => $this->product('Chilli Mixed Pizza', ['strength' => 'Large', 'selling_price' => 9000, 'variant_group' => 'chilli mixed pizza', ...$attrs]),
            'Mini' => $this->product('Chilli Mixed Pizza', ['strength' => 'Mini', 'selling_price' => 3000, 'variant_group' => 'chilli mixed pizza', 'barcode' => '111222', ...$attrs]),
            'Medium' => $this->product('Chilli Mixed Pizza', ['strength' => 'Medium', 'selling_price' => 6000, 'variant_group' => 'chilli mixed pizza', ...$attrs]),
        ];
    }

    public function test_without_the_flag_each_size_stays_its_own_item_and_carries_its_group(): void
    {
        $this->pizza();
        $this->product('Jollof Rice');

        $res = $this->getJson(self::URL)->assertOk();

        $this->assertSame(4, $res->json('meta.total'));
        $items = collect($res->json('data'));
        $this->assertSame(['chilli mixed pizza', 'chilli mixed pizza', 'chilli mixed pizza', null], $items->pluck('variant_group')->all());
        $this->assertTrue($items->every(fn (array $item) => ! array_key_exists('sizes', $item)));
    }

    public function test_grouped_catalog_returns_one_item_per_dish_with_sizes_by_price_then_name(): void
    {
        $sizes = $this->pizza();
        $this->product('Chilli Mixed Pizza', ['strength' => 'Family', 'variant_group' => 'chilli mixed pizza', 'show_online' => false]);
        $this->product('Chilli Mixed Pizza', ['strength' => 'Party', 'variant_group' => 'chilli mixed pizza', 'is_controlled' => true]);
        $this->product('Chilli Mixed Pizza', ['strength' => 'Duo A', 'selling_price' => 6000, 'variant_group' => 'chilli mixed pizza', 'name' => 'Chilli Mixed Pizza Duo']);
        $jollof = $this->product('Jollof Rice');

        $res = $this->getJson(self::URL.'?group=sizes')->assertOk();

        $this->assertSame(2, $res->json('meta.total'));
        $this->assertCount(2, $res->json('data'));

        $dish = $res->json('data.0');
        $this->assertSame('chilli mixed pizza', $dish['variant_group']);
        $this->assertSame($sizes['Mini']->id, $dish['id']);
        $this->assertSame(['Mini', 'Duo A', 'Medium', 'Large'], array_column($dish['sizes'], 'strength'));
        $this->assertSame([3000, 6000, 6000, 9000], array_map('intval', array_column($dish['sizes'], 'selling_price')));
        $this->assertSame($sizes['Mini']->id, $dish['sizes'][0]['id']);

        $solo = $res->json('data.1');
        $this->assertSame($jollof->id, $solo['id']);
        $this->assertNull($solo['variant_group']);
        $this->assertArrayNotHasKey('sizes', $solo);
    }

    public function test_a_dish_is_never_split_across_pages_and_pages_count_dishes(): void
    {
        for ($i = 1; $i <= 49; $i++) {
            $this->product('A '.str_pad((string) $i, 3, '0', STR_PAD_LEFT));
        }
        $this->pizza(['name' => 'B Pizza', 'variant_group' => 'b pizza']);
        for ($i = 1; $i <= 5; $i++) {
            $this->product('C '.str_pad((string) $i, 3, '0', STR_PAD_LEFT));
        }

        $flat = $this->getJson(self::URL)->assertOk();
        $this->assertSame(57, $flat->json('meta.total'));
        $this->assertSame(1, collect($flat->json('data'))->where('variant_group', 'b pizza')->count());

        $page1 = $this->getJson(self::URL.'?group=sizes')->assertOk();
        $this->assertSame(55, $page1->json('meta.total'));
        $this->assertSame(2, $page1->json('meta.last_page'));
        $this->assertCount(50, $page1->json('data'));
        $this->assertSame('b pizza', $page1->json('data.49.variant_group'));
        $this->assertCount(3, $page1->json('data.49.sizes'));

        $page2 = $this->getJson(self::URL.'?group=sizes&page=2')->assertOk();
        $this->assertSame(['C 001', 'C 002', 'C 003', 'C 004', 'C 005'], collect($page2->json('data'))->pluck('name')->all());
    }

    public function test_search_matching_the_group_name_or_one_size_returns_the_whole_dish(): void
    {
        $this->pizza(['name' => 'Pizza']);
        $this->product('Jollof Rice');

        $byGroup = $this->getJson(self::URL.'?group=sizes&q=chilli')->assertOk();
        $this->assertSame(1, $byGroup->json('meta.total'));
        $this->assertCount(3, $byGroup->json('data.0.sizes'));

        $byOneSize = $this->getJson(self::URL.'?group=sizes&q=111222')->assertOk();
        $this->assertSame(1, $byOneSize->json('meta.total'));
        $this->assertSame(['Mini', 'Medium', 'Large'], array_column($byOneSize->json('data.0.sizes'), 'strength'));

        $this->assertSame(0, $this->getJson(self::URL.'?group=sizes&q=burger')->assertOk()->json('meta.total'));
    }

    public function test_category_counts_count_dishes_when_grouped_and_rows_otherwise(): void
    {
        $pizzas = Category::create(['id' => (string) Str::uuid(), 'name' => 'Pizzas']);
        $this->pizza(['category_id' => $pizzas->id]);
        $this->product('Pepperoni Pizza', ['category_id' => $pizzas->id]);

        $grouped = $this->getJson(self::URL.'?group=sizes&category='.$pizzas->id)->assertOk();
        $this->assertSame([['id' => $pizzas->id, 'name' => 'Pizzas', 'count' => 2]], $grouped->json('categories'));
        $this->assertSame(2, $grouped->json('meta.total'));

        $flat = $this->getJson(self::URL)->assertOk();
        $this->assertSame([['id' => $pizzas->id, 'name' => 'Pizzas', 'count' => 4]], $flat->json('categories'));
    }

    public function test_products_without_a_group_never_merge_even_with_the_same_name(): void
    {
        $this->product('Small Chops', ['variant_group' => null]);
        $this->product('Small Chops', ['variant_group' => null]);

        $res = $this->getJson(self::URL.'?group=sizes')->assertOk();

        $this->assertSame(2, $res->json('meta.total'));
        $this->assertTrue(collect($res->json('data'))->every(fn (array $item) => $item['variant_group'] === null && ! array_key_exists('sizes', $item)));
    }

    public function test_a_dish_with_any_size_in_stock_sorts_before_sold_out_items(): void
    {
        $this->product('Aardvark Stew', ['track_stock' => true]);
        $sizes = $this->pizza(['track_stock' => true]);
        StockBatch::create([
            'product_id' => $sizes['Large']->id, 'user_id' => $this->owner->id, 'store_id' => $this->store->id,
            'batch_number' => 'B-1', 'quantity' => 4, 'cost_price' => 50, 'expiry_date' => now()->addYear(),
        ]);

        $res = $this->getJson(self::URL.'?group=sizes')->assertOk();

        $this->assertSame(['chilli mixed pizza', null], collect($res->json('data'))->pluck('variant_group')->all());
        $this->assertSame([0, 0, 4], array_map('intval', array_column($res->json('data.0.sizes'), 'stock_quantity')));
    }

    public function test_requesting_ids_stays_flat_even_with_the_flag_so_cart_repricing_keeps_working(): void
    {
        $sizes = $this->pizza();

        $res = $this->getJson(self::URL.'?group=sizes&ids='.$sizes['Large']->id.','.$sizes['Mini']->id)->assertOk();

        $this->assertSame(2, $res->json('meta.total'));
        $this->assertEqualsCanonicalizing([$sizes['Large']->id, $sizes['Mini']->id], collect($res->json('data'))->pluck('id')->all());
        $this->assertTrue(collect($res->json('data'))->every(fn (array $item) => ! array_key_exists('sizes', $item)));
    }

    private function batch(Product $product, float $quantity, ?string $storeId): void
    {
        StockBatch::create([
            'product_id' => $product->id, 'user_id' => $this->owner->id, 'store_id' => $storeId,
            'batch_number' => 'B-'.Str::random(6), 'quantity' => $quantity, 'cost_price' => 50, 'expiry_date' => now()->addYear(),
        ]);
    }

    public function test_dish_stock_sums_only_this_branch_and_shared_batches_so_ordering_ignores_other_branches(): void
    {
        $otherBranch = Store::create([
            'user_id' => $this->owner->id, 'name' => 'Annex', 'device_id' => 'DEV-annex', 'status' => 'Active', 'online_store_enabled' => true,
        ]);
        $stew = $this->product('Aardvark Stew', ['track_stock' => true, 'store_id' => null]);
        $sizes = $this->pizza(['track_stock' => true]);
        $hidden = $this->product('Hidden Soup', ['track_stock' => true, 'show_online' => false]);
        $this->batch($sizes['Large'], 10, $otherBranch->id);
        $this->batch($hidden, 7, null);
        $this->batch($stew, 2, null);
        $zebra = $this->product('Zebra Wrap', ['track_stock' => true]);
        $this->batch($zebra, 3, $this->store->id);

        $res = $this->getJson(self::URL.'?group=sizes')->assertOk();

        $this->assertSame(['Aardvark Stew', 'Zebra Wrap', 'Chilli Mixed Pizza'], collect($res->json('data'))->pluck('name')->all());
        $this->assertSame([0, 0, 0], array_map('intval', array_column($res->json('data.2.sizes'), 'stock_quantity')));
        $this->assertSame(2, (int) $res->json('data.0.stock_quantity'));
    }

    public function test_a_size_group_literally_named_zero_keeps_its_card_and_sizes(): void
    {
        $this->product('Zero Combo', ['strength' => 'Small', 'selling_price' => 1000, 'variant_group' => '0']);
        $this->product('Zero Combo', ['strength' => 'Large', 'selling_price' => 2000, 'variant_group' => '0']);

        $res = $this->getJson(self::URL.'?group=sizes')->assertOk();

        $this->assertSame(1, $res->json('meta.total'));
        $this->assertSame('0', $res->json('data.0.variant_group'));
        $this->assertSame(['Small', 'Large'], array_column($res->json('data.0.sizes'), 'strength'));
    }

    public function test_groups_that_differ_only_by_accent_keep_every_size_on_the_card_the_database_grouped_them_into(): void
    {
        $this->product('Crème Brûlée', ['strength' => 'Small', 'selling_price' => 1000, 'variant_group' => 'crème brûlée']);
        $this->product('Creme Brulee', ['strength' => 'Large', 'selling_price' => 2000, 'variant_group' => 'creme brulee']);

        $res = $this->getJson(self::URL.'?group=sizes')->assertOk();

        $items = collect($res->json('data'));
        $this->assertSame($res->json('meta.total'), $items->count());
        $this->assertSame(['Large', 'Small'], $items->flatMap(fn (array $item) => array_column($item['sizes'], 'strength'))->sort()->values()->all());
        $this->assertTrue($items->every(fn (array $item) => collect($item['sizes'])->every(fn (array $size) => $size['variant_group'] === $item['variant_group'])));
    }

    public function test_a_category_filter_matching_one_size_returns_the_whole_dish_with_sizes_from_other_categories(): void
    {
        $pizzas = Category::create(['id' => (string) Str::uuid(), 'name' => 'Pizzas']);
        $specials = Category::create(['id' => (string) Str::uuid(), 'name' => 'Specials']);
        $this->product('Chilli Mixed Pizza', ['strength' => 'Mini', 'selling_price' => 3000, 'variant_group' => 'chilli mixed pizza', 'category_id' => $pizzas->id]);
        $this->product('Chilli Mixed Pizza', ['strength' => 'Large', 'selling_price' => 9000, 'variant_group' => 'chilli mixed pizza', 'category_id' => $specials->id]);
        $this->product('Pepperoni Pizza', ['category_id' => $pizzas->id]);

        $res = $this->getJson(self::URL.'?group=sizes&category='.$specials->id)->assertOk();

        $this->assertSame(1, $res->json('meta.total'));
        $this->assertSame(['Mini', 'Large'], array_column($res->json('data.0.sizes'), 'strength'));
        $this->assertEqualsCanonicalizing(
            [['id' => $pizzas->id, 'name' => 'Pizzas', 'count' => 2], ['id' => $specials->id, 'name' => 'Specials', 'count' => 1]],
            $res->json('categories'),
        );
    }

    public function test_each_nested_size_carries_its_own_active_addons(): void
    {
        $sizes = $this->pizza();
        $cheese = $this->product('Extra Cheese', ['is_addon' => true, 'show_online' => false, 'selling_price' => 500]);
        ProductAddon::create([
            'store_id' => $this->store->id, 'parent_product_id' => $sizes['Large']->id, 'addon_product_id' => $cheese->id,
            'price_override' => '700.00', 'sort_order' => 0, '_version' => 1, '_synced' => false, '_deleted' => false,
        ]);

        $res = $this->getJson(self::URL.'?group=sizes')->assertOk();

        $bySize = collect($res->json('data.0.sizes'))->keyBy('strength');
        $this->assertSame([], $bySize['Mini']['addons']);
        $this->assertSame([], $bySize['Medium']['addons']);
        $this->assertSame([$cheese->id], array_column($bySize['Large']['addons'], 'id'));
        $this->assertSame(700, (int) $bySize['Large']['addons'][0]['effective_price']);
    }
}
