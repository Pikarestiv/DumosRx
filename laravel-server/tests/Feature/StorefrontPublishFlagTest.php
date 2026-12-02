<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Admin\AdminCatalogService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\Concerns\BuildsStorefrontPlans;
use Tests\TestCase;

/** A-440: show_online is the single publish flag; is_active no longer hides a product and a controlled drug cannot be published. */
class StorefrontPublishFlagTest extends TestCase
{
    use BuildsStorefrontPlans;
    use RefreshDatabase;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        $this->grantEveryStorefrontEntitlementToEveryPlan();
        SystemConfig::setVal('subscription_plans', ['tiers' => ['enterprise' => [
            'features' => ['store_url' => true, 'cloud_sync' => true], 'limits' => ['stores' => -1],
        ]]]);
        [$this->owner, $this->store] = $this->storefrontOwner('flag-store', 'enterprise');
    }

    private function product(array $attrs = []): Product
    {
        return Product::create(array_merge([
            'name' => 'Item '.Str::random(5), 'selling_price' => 100, 'show_online' => true,
            'user_id' => $this->owner->id, 'store_id' => $this->store->id,
        ], $attrs));
    }

    private function push(string $operation, string $id, array $payload)
    {
        return $this->actingAs($this->owner)->withoutMiddleware()->postJson('/api/v1/app/sync/push', [
            'changes' => [['table_name' => 'products', 'operation' => $operation, 'record_id' => $id, 'payload' => ['id' => $id, ...$payload]]],
        ], ['X-Store-Id' => $this->store->id])->assertOk();
    }

    public function test_a_product_with_is_active_off_is_listed_counted_searchable_and_categorised(): void
    {
        $category = Category::create(['name' => 'Analgesics', 'user_id' => $this->owner->id, 'store_id' => $this->store->id]);
        $product = $this->product(['name' => 'Panadol Extra', 'is_active' => false, 'category_id' => $category->id]);

        $landing = $this->getJson('/api/v1/storefront/flag-store')->assertOk();
        $this->assertSame([$product->id], collect($landing->json('products'))->pluck('id')->all());
        $this->assertSame(1, $landing->json('product_count'));

        $search = $this->getJson('/api/v1/storefront/flag-store/products?q=panadol')->assertOk();
        $this->assertSame([$product->id], collect($search->json('data'))->pluck('id')->all());
        $this->assertSame([['id' => $category->id, 'name' => 'Analgesics', 'count' => 1]], $search->json('categories'));
    }

    public function test_an_old_client_update_carrying_is_active_zero_does_not_hide_the_product(): void
    {
        $product = $this->product(['is_active' => true]);

        $this->push('UPDATE', $product->id, ['selling_price' => 250, 'is_active' => 0, 'show_online' => 1, '_version' => $product->_version]);

        $this->assertFalse($product->fresh()->is_active);
        $listed = $this->getJson('/api/v1/storefront/flag-store/products')->assertOk()->json('data');
        $this->assertSame([[$product->id, 250]], collect($listed)->map(fn ($row) => [$row['id'], (int) $row['selling_price']])->all());
    }

    public function test_a_controlled_product_pushed_as_shown_online_is_stored_hidden_and_versioned_for_the_till(): void
    {
        $id = (string) Str::uuid();

        $response = $this->push('INSERT', $id, [
            'name' => 'Tramadol', 'selling_price' => 50, 'is_controlled' => 1, 'show_online' => 1,
            'user_id' => $this->owner->id, 'store_id' => $this->store->id,
        ]);

        $stored = Product::findOrFail($id);
        $this->assertFalse($stored->show_online);
        $this->assertGreaterThan((int) $response->json('versions.products.'.$id), $stored->_version);
    }

    public function test_marking_a_listed_product_controlled_takes_it_offline(): void
    {
        $product = $this->product();

        $response = $this->push('UPDATE', $product->id, ['is_controlled' => 1, '_version' => $product->_version]);

        $fresh = $product->fresh();
        $this->assertTrue($fresh->is_controlled);
        $this->assertFalse($fresh->show_online);
        $this->assertGreaterThan((int) $response->json('versions.products.'.$product->id), $fresh->_version);
        $this->assertSame(0, $this->getJson('/api/v1/storefront/flag-store')->json('product_count'));
    }

    public function test_turning_a_controlled_product_online_is_refused(): void
    {
        $product = $this->product(['is_controlled' => true, 'show_online' => false]);

        $this->push('UPDATE', $product->id, ['show_online' => 1, 'name' => 'Renamed', '_version' => $product->_version]);

        $fresh = $product->fresh();
        $this->assertFalse($fresh->show_online);
        $this->assertSame('Renamed', $fresh->name);
    }

    public function test_a_store_less_controlled_product_is_still_kept_offline(): void
    {
        $id = (string) Str::uuid();

        $this->push('INSERT', $id, ['name' => 'Codeine', 'is_controlled' => 1, 'show_online' => 1, 'user_id' => $this->owner->id]);

        $this->assertFalse(Product::findOrFail($id)->show_online);
    }

    public function test_the_admin_catalog_labels_a_product_by_its_publish_flag_not_is_active(): void
    {
        $this->product(['name' => 'Inactive but online', 'is_active' => false, 'show_online' => true]);
        $this->product(['name' => 'Offline', 'is_active' => true, 'show_online' => false]);

        $rows = collect(app(AdminCatalogService::class)->getGlobalProducts()['data'])->pluck('status', 'name')->all();

        $this->assertSame(['Inactive but online' => 'Online', 'Offline' => 'Not online'], $rows);
    }
}
