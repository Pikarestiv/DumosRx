<?php

namespace Tests\Feature;

use App\Models\OnlineOrder;
use App\Models\OnlineOrderItem;
use App\Models\Product;
use App\Models\ProductAddon;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\SaleReturn;
use App\Models\SaleReturnItem;
use App\Models\Store;
use App\Models\User;
use App\Services\Sync\ProductAddonLinkService;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\TestCase;

class ProductAddonModelTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::create([
            'first_name' => 'Menu',
            'last_name' => 'Owner',
            'email' => 'addon-model@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'admin',
        ]);

        $this->store = Store::create([
            'user_id' => $this->owner->id,
            'name' => 'Pizzeria',
            'device_id' => 'WEB-ADDON-1',
            'store_type' => 'restaurant',
            'online_store_enabled' => true,
        ]);
    }

    private function makeProduct(string $name, float $price, bool $isAddon = false): Product
    {
        return Product::create([
            'user_id' => $this->owner->id,
            'store_id' => $this->store->id,
            'name' => $name,
            'selling_price' => $price,
            'is_addon' => $isAddon ?: null,
            'track_stock' => false,
        ]);
    }

    public function test_unique_constraint_prevents_duplicate_parent_addon_pairs(): void
    {
        $pizza = $this->makeProduct('Margherita Pizza', 4500);
        $cheese = $this->makeProduct('Extra Cheese', 500, true);

        ProductAddon::create([
            'store_id' => $this->store->id,
            'parent_product_id' => $pizza->id,
            'addon_product_id' => $cheese->id,
            'sort_order' => 0,
        ]);

        $this->expectException(QueryException::class);

        ProductAddon::create([
            'store_id' => $this->store->id,
            'parent_product_id' => $pizza->id,
            'addon_product_id' => $cheese->id,
            'sort_order' => 1,
        ]);
    }

    public function test_link_service_updates_existing_and_reactivates_soft_deleted_links(): void
    {
        $pizza = $this->makeProduct('Pepperoni Pizza', 5500);
        $olive = $this->makeProduct('Black Olives', 400, true);
        $service = new ProductAddonLinkService;

        $created = $service->upsertLink($pizza->id, $olive->id, $this->store->id, 350.0, 2);
        $this->assertSame('350.00', $created->price_override);
        $this->assertSame(2, $created->sort_order);

        $updated = $service->upsertLink($pizza->id, $olive->id, $this->store->id, null, 1, (string) Str::uuid());
        $this->assertSame($created->id, $updated->id);
        $this->assertNull($updated->price_override);
        $this->assertSame(1, $updated->sort_order);
        $this->assertSame(2, $updated->_version);
        $this->assertSame(1, ProductAddon::withTrashed()->count());

        $updated->update(['_deleted' => true]);
        $updated->delete();
        $this->assertCount(0, $pizza->fresh()->addonLinks);

        $reactivated = $service->upsertLink($pizza->id, $olive->id, $this->store->id, 450.0, 0);
        $this->assertSame($created->id, $reactivated->id);
        $this->assertFalse($reactivated->trashed());
        $this->assertFalse($reactivated->_deleted);
        $this->assertSame('450.00', $reactivated->price_override);
        $this->assertSame(3, $reactivated->_version);
    }

    public function test_addon_links_and_is_addon_flag_dirty_parent_storefront(): void
    {
        $pizza = $this->makeProduct('Chicken Pizza', 6500);
        $dip = $this->makeProduct('Garlic Dip', 300, true);

        DB::table('stores')->where('id', $this->store->id)->update(['storefront_dirty_at' => null]);

        $link = ProductAddon::create([
            'store_id' => $this->store->id,
            'parent_product_id' => $pizza->id,
            'addon_product_id' => $dip->id,
        ]);
        $this->assertNotNull(Store::find($this->store->id)->storefront_dirty_at);

        DB::table('stores')->where('id', $this->store->id)->update(['storefront_dirty_at' => null]);
        $link->delete();
        $this->assertNotNull(Store::find($this->store->id)->storefront_dirty_at);

        DB::table('stores')->where('id', $this->store->id)->update(['storefront_dirty_at' => null]);
        $pizza->update(['is_addon' => false]);
        $this->assertNotNull(Store::find($this->store->id)->storefront_dirty_at);
    }

    public function test_line_parent_and_return_pairing_columns_persist_and_link(): void
    {
        $pizza = $this->makeProduct('BBQ Pizza', 7000);
        $cheese = $this->makeProduct('Extra Cheese', 500, true);

        $sale = Sale::create([
            'store_id' => $this->store->id,
            'cashier_id' => $this->owner->id,
            'transaction_number' => 'TXN-PARENT-1',
            'subtotal' => 7500,
            'total_amount' => 7500,
            'payment_method' => 'cash',
            'payment_status' => 'completed',
            'amount_paid' => 7500,
            'change_given' => 0,
            'transaction_date' => now(),
        ]);

        $parentSaleLine = SaleItem::create([
            'sale_id' => $sale->id,
            'product_id' => $pizza->id,
            'product_name' => 'BBQ Pizza – Large',
            'quantity' => 1,
            'unit_price' => 7000,
            'total_price' => 7000,
        ]);

        $childSaleLine = SaleItem::create([
            'sale_id' => $sale->id,
            'product_id' => $cheese->id,
            'product_name' => 'Extra Cheese',
            'parent_line_id' => $parentSaleLine->id,
            'quantity' => 1,
            'unit_price' => 500,
            'total_price' => 500,
        ]);

        $this->assertSame($parentSaleLine->id, $childSaleLine->parentLine->id);
        $this->assertSame([$childSaleLine->id], $parentSaleLine->addonLines->pluck('id')->all());

        $order = OnlineOrder::create([
            'store_id' => $this->store->id,
            'customer_name' => 'Ada',
            'customer_phone' => '08012345678',
            'total_amount' => 7500,
            'payment_method' => 'in_store',
            'payment_status' => 'pending',
            'order_status' => 'pending',
        ]);

        $parentOrderLine = OnlineOrderItem::create([
            'online_order_id' => $order->id,
            'product_id' => $pizza->id,
            'quantity' => 1,
            'unit_price' => 7000,
            'subtotal' => 7000,
        ]);

        $childOrderLine = OnlineOrderItem::create([
            'online_order_id' => $order->id,
            'product_id' => $cheese->id,
            'parent_line_id' => $parentOrderLine->id,
            'quantity' => 1,
            'unit_price' => 500,
            'subtotal' => 500,
        ]);

        $this->assertSame($parentOrderLine->id, $childOrderLine->parentLine->id);
        $this->assertSame([$childOrderLine->id], $parentOrderLine->addonLines->pluck('id')->all());

        $saleReturn = SaleReturn::create([
            'sale_id' => $sale->id,
            'user_id' => $this->owner->id,
            'reason' => 'Wrong extra',
            'total_refunded' => 500,
        ]);

        $returnItem = SaleReturnItem::create([
            'return_id' => $saleReturn->id,
            'sale_item_id' => $childSaleLine->id,
            'product_id' => $cheese->id,
            'quantity' => 1,
            'unit_price' => 500,
            'subtotal' => 500,
        ]);

        $this->assertSame($childSaleLine->id, $returnItem->saleItem->id);
    }

    public function test_migration_is_cleanly_reversible(): void
    {
        $migration = require database_path('migrations/2026_12_06_000001_add_product_addons_and_line_parent_columns.php');

        $migration->down();
        $this->assertFalse(Schema::hasTable('product_addons'));
        $this->assertFalse(Schema::hasColumn('sale_items', 'parent_line_id'));
        $this->assertFalse(Schema::hasColumn('online_order_items', 'parent_line_id'));
        $this->assertFalse(Schema::hasColumn('return_items', 'sale_item_id'));

        $migration->up();
        $this->assertTrue(Schema::hasTable('product_addons'));
        $this->assertTrue(Schema::hasColumns('sale_items', ['parent_line_id']));
        $this->assertTrue(Schema::hasColumns('online_order_items', ['parent_line_id']));
        $this->assertTrue(Schema::hasColumns('return_items', ['sale_item_id']));
    }
}
