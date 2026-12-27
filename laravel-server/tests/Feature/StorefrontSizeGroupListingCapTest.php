<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Storefront\StorefrontListingCap;
use App\Services\Storefront\StorefrontListingTrimmer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\Concerns\BuildsStorefrontPlans;
use Tests\TestCase;

/** A size group (products sharing variant_group) is one online listing slot and is listed, trimmed and relisted whole. */
class StorefrontSizeGroupListingCapTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    private const CAP = 3;

    protected User $owner;

    protected Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'storefront_entitlements.plans.pro.max_online_products' => self::CAP,
            'storefront_entitlements.plans.starter.max_online_products' => 1,
        ]);
        SystemConfig::setVal('subscription_plans', ['tiers' => collect(['starter', 'pro', 'enterprise'])->mapWithKeys(fn ($plan) => [
            $plan => ['features' => ['store_url' => true, 'cloud_sync' => true], 'limits' => ['stores' => -1]],
        ])->all()]);
        [$this->owner, $this->store] = $this->storefrontOwner('sizes', 'pro', ['store_type' => 'restaurant']);
        $this->withoutMiddleware();
    }

    private function product(string $name, ?string $group = null, bool $listed = true, ?Store $store = null, bool $controlled = false): Product
    {
        return Product::create([
            'name' => $name, 'selling_price' => 100, 'is_active' => true, 'show_online' => $listed, 'variant_group' => $group,
            'is_controlled' => $controlled, 'user_id' => $this->owner->id, 'store_id' => ($store ?? $this->store)->id,
        ]);
    }

    private function margherita(array $sizes = ['Small', 'Medium', 'Large'], bool $listed = true): array
    {
        return array_map(fn (string $size) => $this->product("Margherita {$size}", 'margherita', $listed), $sizes);
    }

    private function insert(string $name, ?string $group, ?Store $store = null): Product
    {
        $id = (string) Str::uuid();
        $this->actingAs($this->owner)->postJson('/api/v1/app/sync/push', ['changes' => [[
            'table_name' => 'products', 'operation' => 'INSERT', 'record_id' => $id, 'payload' => [
                'id' => $id, 'name' => $name, 'selling_price' => 50, 'is_active' => 1, 'show_online' => 1, 'variant_group' => $group,
                'user_id' => $this->owner->id, 'store_id' => ($store ?? $this->store)->id,
            ],
        ]]], ['X-Store-Id' => ($store ?? $this->store)->id])->assertOk()->assertJsonCount(0, 'failed');

        return Product::findOrFail($id);
    }

    private function sell(Product $product, int $units): void
    {
        $sale = Sale::create([
            'cashier_id' => $this->owner->id, 'store_id' => $this->store->id, 'subtotal' => 100, 'total_amount' => 100,
            'amount_paid' => 100, 'payment_method' => 'cash', 'payment_status' => 'completed', 'transaction_date' => now()->subDay(),
        ]);
        SaleItem::create(['sale_id' => $sale->id, 'product_id' => $product->id, 'quantity' => $units, 'unit_price' => 100, 'total_price' => 100 * $units]);
    }

    private function listedCount(?Store $store = null): int
    {
        return app(StorefrontListingCap::class)->listedCount(($store ?? $this->store)->id);
    }

    private function trim(): void
    {
        app(StorefrontListingTrimmer::class)->trimToCap($this->store->fresh());
    }

    private function onStarterThenUpgradeToPro(): void
    {
        $this->owner->subscriptions()->update(['plan_name' => 'starter']);
        $this->storefrontRow($this->owner, $this->store)->forceFill(['owner_opted_in_at' => now()])->save();
    }

    private function upgradeAndRelist(): void
    {
        $this->owner->subscriptions()->update(['plan_name' => 'pro']);
        app(StorefrontListingTrimmer::class)->relistTrimmed($this->store->fresh());
    }

    /** @param  array<int, Product>  $products */
    private function assertListed(array $products, bool $listed): void
    {
        foreach ($products as $product) {
            $this->assertSame($listed, $product->fresh()->show_online, $product->name);
        }
    }

    private function assertNoGroupIsSplit(): void
    {
        $split = Product::where('store_id', $this->store->id)->whereNotNull('variant_group')->where('is_controlled', false)
            ->groupBy('variant_group')->havingRaw('COUNT(DISTINCT show_online) > 1')->pluck('variant_group');
        $this->assertSame([], $split->all());
    }

    public function test_a_size_group_uses_one_slot(): void
    {
        $this->margherita();
        $this->product('Garlic bread');
        $this->product('Coke');

        $this->assertSame(self::CAP, $this->listedCount());
    }

    public function test_a_new_size_joins_a_listed_group_at_the_cap(): void
    {
        $this->margherita();
        $this->product('Garlic bread');
        $this->product('Coke');

        $xl = $this->insert('Margherita XL', 'margherita');

        $this->assertTrue($xl->show_online);
        $this->assertSame(1, (int) $xl->_version);
        $this->assertSame(self::CAP, $this->listedCount());

        $family = $this->insert('Margherita Family', '  Margherita ');
        $this->assertTrue($family->show_online);
        $this->assertSame('margherita', $family->variant_group);
    }

    public function test_a_new_group_past_the_cap_is_withheld_whole(): void
    {
        $this->margherita();
        $this->product('Garlic bread');
        $this->product('Coke');

        $this->assertFalse($this->insert('Calzone Small', 'calzone')->show_online);
        $this->assertFalse($this->insert('Calzone Medium', 'calzone')->show_online);
    }

    public function test_a_trim_never_splits_a_group_that_ranks_inside_the_cut(): void
    {
        [$small, $medium, $large] = $this->margherita();
        $this->sell($this->product('Alpha'), 10);
        $this->sell($this->product('Bravo'), 8);
        $charlie = $this->product('Charlie');
        $this->sell($charlie, 1);
        $this->sell($small, 5);

        $this->trim();

        $this->assertListed([$small, $medium, $large], true);
        $this->assertListed([$charlie], false);
        $this->assertNoGroupIsSplit();
    }

    public function test_a_trim_never_splits_a_group_that_ranks_outside_the_cut(): void
    {
        [$small, $medium, $large] = $this->margherita();
        $this->sell($this->product('Alpha'), 10);
        $this->sell($this->product('Bravo'), 8);
        $this->sell($this->product('Charlie'), 5);
        $this->sell($large, 1);

        $this->trim();

        $this->assertListed([$small, $medium, $large], false);
        $this->assertNoGroupIsSplit();
    }

    public function test_a_trim_keeps_exactly_cap_slots(): void
    {
        [$small] = $this->margherita();
        $this->sell($small, 5);
        foreach (['Alpha', 'Bravo', 'Charlie', 'Delta'] as $name) {
            $this->product($name);
        }

        $this->trim();

        $this->assertSame(self::CAP, $this->listedCount());
        $this->assertSame(self::CAP + 2, Product::where('store_id', $this->store->id)->where('show_online', true)->count());
        $this->assertNoGroupIsSplit();
    }

    public function test_a_relist_restores_whole_groups_only(): void
    {
        config(['storefront_entitlements.plans.pro.max_online_products' => 2]);
        $this->onStarterThenUpgradeToPro();
        $this->sell($this->product('Alpha'), 10);
        $margherita = $this->margherita(['Small', 'Medium']);
        $this->sell($margherita[0], 5);
        $calzone = [$this->product('Calzone Small', 'calzone'), $this->product('Calzone Medium', 'calzone')];
        $this->sell($calzone[1], 1);
        $this->trim();
        $this->assertListed([...$margherita, ...$calzone], false);

        $this->upgradeAndRelist();

        $this->assertListed($margherita, true);
        $this->assertListed($calzone, false);
        $this->assertSame(2, $this->listedCount());
    }

    public function test_a_size_added_after_the_trim_is_relisted_with_its_group(): void
    {
        $this->onStarterThenUpgradeToPro();
        $this->sell($this->product('Alpha'), 10);
        $margherita = $this->margherita();
        $this->trim();
        $xl = $this->insert('Margherita XL', 'margherita');
        $this->assertFalse($xl->show_online);
        $this->assertDatabaseMissing('storefront_trimmed_listings', ['product_id' => $xl->id]);

        $this->upgradeAndRelist();

        $this->assertListed([...$margherita, $xl], true);
    }

    public function test_groups_are_per_store(): void
    {
        $branch = Store::create(['user_id' => $this->owner->id, 'name' => 'Branch', 'device_id' => 'DEV-sizes-branch', 'status' => 'Active', 'online_store_enabled' => true]);
        $this->margherita(['Small', 'Medium']);
        $this->product('Margherita Small', 'margherita', store: $branch);
        $this->product('Calzone Small', 'calzone', store: $branch);
        $this->assertSame(1, $this->listedCount());
        $this->assertSame(2, $this->listedCount($branch));

        $this->product('Alpha');
        $this->product('Bravo');

        $this->assertFalse($this->insert('Calzone Small', 'calzone')->show_online);
        $this->assertTrue($this->insert('Calzone Medium', 'calzone', $branch)->show_online);
    }

    public function test_a_soft_deleted_member_does_not_count_or_hold_a_slot(): void
    {
        [$small] = $this->margherita(['Small']);
        $this->product('Alpha');
        $this->product('Bravo');
        $this->assertSame(self::CAP, $this->listedCount());

        $small->delete();
        $this->assertSame(self::CAP - 1, $this->listedCount());

        $this->product('Charlie');
        $this->assertFalse($this->insert('Margherita Medium', 'margherita')->show_online);
    }

    /** A-486: under MySQL utf8mb4_unicode_ci both spellings are one group; SQLite compares them as two, and both engines must give the trimmer the cap's count. */
    public function test_a_trim_counts_spelling_variants_of_a_group_the_way_the_cap_does(): void
    {
        $creme = [$this->product('Crème brûlée Small', 'crème brûlée'), $this->product('Creme brulee Large', 'creme brulee')];
        $this->sell($creme[0], 9);
        $this->sell($creme[1], 1);
        foreach (['Alpha' => 8, 'Bravo' => 7, 'Charlie' => 6] as $name => $units) {
            $this->sell($this->product($name), $units);
        }
        $slotsBefore = $this->listedCount();

        $this->trim();

        $this->assertSame(min(self::CAP, $slotsBefore), $this->listedCount());
        $this->assertListed([$creme[0]], true);
        $this->assertNoGroupIsSplit();
    }

    public function test_a_controlled_member_does_not_inflate_a_group(): void
    {
        $this->margherita(['Small', 'Medium']);
        $this->product('Margherita Special', 'margherita', controlled: true);
        $this->assertSame(1, $this->listedCount());

        $this->product('Tramadol Small', 'tramadol', controlled: true);
        $this->assertSame(1, $this->listedCount());
    }
}
