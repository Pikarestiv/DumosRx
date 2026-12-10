<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** The sync push corrects track_stock, is_addon and variant_group a till may not set (restaurant phase 1A). */
class ProductBehaviourGuardTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();
        SystemConfig::setVal('subscription_plans', [
            'tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]],
        ]);
        $this->withoutMiddleware();

        $this->owner = User::create([
            'first_name' => 'Guard', 'last_name' => 'Owner', 'email' => 'behaviour-guard@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'admin',
        ]);
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Main', 'device_id' => 'WEB-GUARD']);
        $this->owner->update(['store_id' => $this->store->id]);
    }

    private function storeType(string $type, ?Store $store = null): void
    {
        DB::table('stores')->where('id', ($store ?? $this->store)->id)->update(['store_type' => $type]);
    }

    private function pushChanges(array $changes, ?Store $session = null)
    {
        return $this->actingAs($this->owner)->postJson('/api/v1/app/sync/push', ['setup' => true, 'changes' => $changes],
            ['X-Store-Id' => ($session ?? $this->store)->id])->assertOk()->assertJsonCount(0, 'failed');
    }

    private function productChange(string $operation, string $id, array $payload): array
    {
        return ['table_name' => 'products', 'operation' => $operation, 'record_id' => $id, 'payload' => ['id' => $id, ...$payload]];
    }

    private function push(string $operation, string $id, array $payload, ?Store $session = null)
    {
        return $this->pushChanges([$this->productChange($operation, $id, $payload)], $session);
    }

    private function insert(array $payload, ?Store $session = null): Product
    {
        $id = (string) Str::uuid();
        $this->push('INSERT', $id, [
            'name' => 'chicken pizza', 'selling_price' => 4500, 'is_active' => 1, 'user_id' => $this->owner->id,
            'store_id' => $this->store->id, ...$payload,
        ], $session);

        return Product::findOrFail($id);
    }

    private function seedProduct(array $extra = []): Product
    {
        DB::table('products')->insert([
            'id' => 'pizza', 'store_id' => $this->store->id, 'user_id' => $this->owner->id, 'name' => 'chicken pizza',
            'selling_price' => 4000, 'is_active' => true, 'show_online' => false, '_version' => 3,
            'created_at' => now(), 'updated_at' => now(), ...$extra,
        ]);

        return Product::findOrFail('pizza');
    }

    private function batch(string $id, float $quantity, array $extra = []): void
    {
        DB::table('stock_batches')->insert([
            'id' => $id, 'product_id' => 'pizza', 'store_id' => $this->store->id, 'batch_number' => $id, 'quantity' => $quantity,
            'cost_price' => 1000, 'is_active' => true, '_version' => 1, 'created_at' => now(), 'updated_at' => now(), ...$extra,
        ]);
    }

    private function assertPulledBack(Product $before, $response): void
    {
        $this->assertGreaterThan((int) $response->json('versions.products.'.$before->id), (int) $before->fresh()->_version);
    }

    public function test_a_pharmacy_cannot_turn_stock_tracking_off(): void
    {
        $this->storeType('pharmacy');

        $product = $this->insert(['track_stock' => 0]);

        $this->assertTrue($product->track_stock);
        $this->assertGreaterThan(1, $product->_version);
    }

    public static function nonRestaurantTypes(): array
    {
        return [['pharmacy'], ['general'], ['supermarket'], ['hardware']];
    }

    public static function nonPharmacyTypes(): array
    {
        return [
            ['restaurant'], ['supermarket'], ['grocery'], ['general'], ['beauty'],
            ['hardware'], ['fashion'], ['electronics'], ['auto_parts'], ['stationery'],
            ['agro'], ['other'],
        ];
    }

    public function test_a_pharmacy_update_turning_stock_tracking_off_is_reverted_and_pulled_back(): void
    {
        $this->storeType('pharmacy');
        $product = $this->seedProduct();

        $response = $this->push('UPDATE', 'pizza', ['track_stock' => 0, 'name' => 'Renamed', '_version' => 3]);

        $fresh = $product->fresh();
        $this->assertTrue($fresh->track_stock);
        $this->assertSame('Renamed', $fresh->name);
        $this->assertPulledBack($product, $response);
    }

    #[DataProvider('nonPharmacyTypes')]
    public function test_every_non_pharmacy_vertical_can_turn_stock_tracking_off(string $type): void
    {
        $this->storeType($type);
        $inserted = $this->insert(['track_stock' => 0, 'default_cost_price' => 1400]);
        $this->assertFalse($inserted->track_stock);
        $this->assertSame('1400.00', $inserted->default_cost_price);

        $product = $this->seedProduct();

        $response = $this->push('UPDATE', 'pizza', ['track_stock' => 0, '_version' => 3]);

        $this->assertFalse($product->fresh()->track_stock);
        $this->assertSame((int) $response->json('versions.products.pizza'), (int) $product->fresh()->_version);
    }

    public function test_a_restaurant_can_mark_a_product_as_an_addon(): void
    {
        $this->storeType('restaurant');

        $inserted = $this->insert(['is_addon' => 1]);
        $this->assertTrue($inserted->is_addon);

        $product = $this->seedProduct();
        $response = $this->push('UPDATE', 'pizza', ['is_addon' => 1, '_version' => 3]);

        $fresh = $product->fresh();
        $this->assertTrue($fresh->is_addon);
        $this->assertSame((int) $response->json('versions.products.pizza'), (int) $fresh->_version);
    }

    #[DataProvider('nonRestaurantTypes')]
    public function test_a_non_restaurant_store_reverts_addon_flag_to_null(string $type): void
    {
        $this->storeType($type);

        $inserted = $this->insert(['is_addon' => 1]);
        $this->assertNull($inserted->is_addon);
        $this->assertGreaterThan(1, $inserted->_version);

        $product = $this->seedProduct();
        $response = $this->push('UPDATE', 'pizza', ['is_addon' => 1, '_version' => 3]);

        $this->assertNull($product->fresh()->is_addon);
        $this->assertPulledBack($product, $response);
    }

    public function test_addon_flag_reverts_to_null_when_product_has_active_child_addons(): void
    {
        $this->storeType('restaurant');
        $pizza = $this->seedProduct();
        $cheese = $this->insert(['is_addon' => 1, 'name' => 'Extra Cheese']);

        $linkId = (string) Str::uuid();
        DB::table('product_addons')->insert([
            'id' => $linkId,
            'store_id' => $this->store->id,
            'parent_product_id' => $pizza->id,
            'addon_product_id' => $cheese->id,
            'sort_order' => 0,
            '_version' => 1,
            '_synced' => 0,
            '_deleted' => 0,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $blockedResponse = $this->push('UPDATE', 'pizza', ['is_addon' => 1, '_version' => 3]);
        $this->assertNull($pizza->fresh()->is_addon);
        $this->assertPulledBack($pizza, $blockedResponse);

        // Once the child link is soft-deleted, marking the product as an add-on succeeds.
        DB::table('product_addons')->where('id', $linkId)->update(['deleted_at' => now(), '_deleted' => 1]);

        $allowedResponse = $this->push('UPDATE', 'pizza', ['is_addon' => 1, '_version' => (int) $pizza->fresh()->_version]);
        $this->assertTrue($pizza->fresh()->is_addon);
        $this->assertSame((int) $allowedResponse->json('versions.products.pizza'), (int) $pizza->fresh()->_version);
    }

    public function test_addon_flag_reverts_after_store_stops_being_a_restaurant(): void
    {
        $product = $this->seedProduct(['is_addon' => true]);
        $this->storeType('pharmacy');

        $response = $this->push('UPDATE', 'pizza', ['selling_price' => 5000, '_version' => 3]);

        $this->assertNull($product->fresh()->is_addon);
        $this->assertPulledBack($product, $response);
    }

    public function test_a_size_group_key_is_trimmed_and_lowercased_and_restamped(): void
    {
        $this->storeType('restaurant');
        $product = $this->seedProduct(['variant_group' => 'margherita']);

        $response = $this->push('UPDATE', 'pizza', ['variant_group' => '  Margherita ', '_version' => 3]);
        $this->assertSame('margherita', $product->fresh()->variant_group);
        $this->assertPulledBack($product, $response);

        $this->assertSame(str_repeat('a', 100), $this->insert(['variant_group' => str_repeat('A', 120)])->variant_group);
        $this->assertNull($this->insert(['variant_group' => '   '])->variant_group);
        $this->assertNull($this->insert(['variant_group' => ''])->variant_group);
    }

    public function test_an_already_normalised_size_group_key_is_not_restamped(): void
    {
        $this->storeType('restaurant');
        $product = $this->seedProduct(['variant_group' => 'margherita']);

        $response = $this->push('UPDATE', 'pizza', ['variant_group' => 'margherita', '_version' => 3]);

        $this->assertSame((int) $response->json('versions.products.pizza'), (int) $product->fresh()->_version);
    }

    public function test_a_storeless_product_keeps_its_untracked_flag(): void
    {
        $second = Store::create(['user_id' => $this->owner->id, 'name' => 'Second', 'device_id' => 'WEB-GUARD-2']);

        $product = $this->insert(['track_stock' => 0, 'store_id' => null], $second);

        $this->assertNull($product->store_id);
        $this->assertFalse($product->track_stock);
    }

    public function test_a_known_pharmacy_store_gets_it_corrected_while_non_pharmacy_stores_keep_it(): void
    {
        $fashion = Store::create(['user_id' => $this->owner->id, 'name' => 'Fashion', 'device_id' => 'WEB-GUARD-2']);
        $this->storeType('fashion', $fashion);
        $this->storeType('pharmacy');

        $pharmProduct = $this->insert(['track_stock' => 0]);
        $this->assertSame($this->store->id, $pharmProduct->store_id);
        $this->assertTrue($pharmProduct->track_stock);

        $fashionProduct = $this->insert(['track_stock' => 0, 'store_id' => $fashion->id], $fashion);
        $this->assertFalse($fashionProduct->track_stock);
    }

    public function test_an_untracked_item_stays_untracked_on_category_change_to_fashion_and_reverts_only_for_pharmacy(): void
    {
        $product = $this->seedProduct(['track_stock' => false]);
        $this->storeType('fashion');

        $response = $this->push('UPDATE', 'pizza', ['selling_price' => 5000, '_version' => 3]);
        $this->assertFalse($product->fresh()->track_stock);
        $this->assertSame((int) $response->json('versions.products.pizza'), (int) $product->fresh()->_version);

        $this->storeType('pharmacy');
        $pharmResponse = $this->push('UPDATE', 'pizza', ['selling_price' => 5500, '_version' => (int) $product->fresh()->_version]);
        $this->assertTrue($product->fresh()->track_stock);
        $this->assertPulledBack($product, $pharmResponse);
    }

    public function test_stock_tracking_cannot_be_turned_off_in_fashion_or_restaurant_while_stock_is_on_hand(): void
    {
        foreach (['restaurant', 'fashion'] as $type) {
            DB::table('stock_batches')->delete();
            DB::table('products')->where('id', 'pizza')->delete();
            $this->storeType($type);
            $product = $this->seedProduct();
            $this->batch('on-hand', 5);

            $response = $this->push('UPDATE', 'pizza', ['track_stock' => 0, '_version' => 3]);

            $this->assertTrue($product->fresh()->track_stock);
            $this->assertPulledBack($product, $response);
        }
    }

    public function test_stock_tracking_can_be_turned_off_when_only_empty_inactive_or_deleted_batches_hold_stock(): void
    {
        $this->storeType('restaurant');
        $product = $this->seedProduct();
        $this->batch('empty', 0);
        $this->batch('sold-through', -2);
        $this->batch('drained', 2);
        $this->batch('inactive', 4, ['is_active' => false]);
        $this->batch('deleted', 6, ['deleted_at' => now()]);

        $this->push('UPDATE', 'pizza', ['track_stock' => 0, '_version' => 3]);

        $this->assertFalse($product->fresh()->track_stock);
    }

    public function test_an_already_untracked_product_is_not_blocked_by_a_phantom_batch(): void
    {
        $this->storeType('restaurant');
        $product = $this->seedProduct(['track_stock' => false]);
        $this->batch('phantom', 3);

        $response = $this->push('UPDATE', 'pizza', ['track_stock' => 0, 'name' => 'Pepperoni', '_version' => 3]);

        $this->assertFalse($product->fresh()->track_stock);
        $this->assertSame((int) $response->json('versions.products.pizza'), (int) $product->fresh()->_version);
    }

    public function test_switching_off_before_the_same_pushs_stock_draining_sale_self_corrects(): void
    {
        $this->storeType('restaurant');
        $product = $this->seedProduct();
        $this->batch('last-five', 5);

        $response = $this->pushChanges([
            $this->productChange('UPDATE', 'pizza', ['track_stock' => 0, '_version' => 3]),
            ['table_name' => 'stock_movements', 'operation' => 'INSERT', 'record_id' => 'm-sale', 'payload' => [
                'id' => 'm-sale', 'stock_batch_id' => 'last-five', 'product_id' => 'pizza', 'quantity' => -5,
                'movement_type' => 'sale', 'reference_type' => 'sale', 'reference_id' => 'sale-1', 'performed_by' => $this->owner->id,
            ]],
        ]);

        $this->assertSame(0.0, (float) DB::table('stock_batches')->where('id', 'last-five')->value('quantity'));
        $this->assertTrue($product->fresh()->track_stock);
        $this->assertPulledBack($product, $response);

        $this->push('UPDATE', 'pizza', ['track_stock' => 0, '_version' => (int) $product->fresh()->_version]);

        $this->assertFalse($product->fresh()->track_stock);
    }

    public function test_a_stale_tills_sale_of_an_untracked_item_is_accepted(): void
    {
        $this->storeType('restaurant');
        $this->seedProduct(['track_stock' => false]);
        $saleId = (string) Str::uuid();

        $this->pushChanges([
            ['table_name' => 'sales', 'operation' => 'INSERT', 'record_id' => $saleId, 'payload' => [
                'id' => $saleId, 'user_id' => $this->owner->id, 'store_id' => $this->store->id,
                'total_amount' => 8000, 'amount_paid' => 8000, 'payment_method' => 'cash',
            ]],
            ['table_name' => 'sale_items', 'operation' => 'INSERT', 'record_id' => 'line-1', 'payload' => [
                'id' => 'line-1', 'sale_id' => $saleId, 'product_id' => 'pizza', 'stock_batch_id' => null,
                'quantity' => 2, 'unit_price' => 4000, 'total_price' => 8000,
            ]],
        ]);

        $this->assertTrue(DB::table('sales')->where('id', $saleId)->exists());
        $this->assertSame('pizza', DB::table('sale_items')->where('id', 'line-1')->value('product_id'));
        $this->assertNull(DB::table('sale_items')->where('id', 'line-1')->value('stock_batch_id'));
    }
}
