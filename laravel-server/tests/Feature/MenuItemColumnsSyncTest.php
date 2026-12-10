<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class MenuItemColumnsSyncTest extends TestCase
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
            'first_name' => 'Pizza', 'last_name' => 'Owner', 'email' => 'menu-columns@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'admin',
        ]);
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Pizzeria', 'device_id' => 'WEB-MENU-COLS']);
        $this->owner->update(['store_id' => $this->store->id]);
        DB::table('stores')->update(['store_type' => 'restaurant']);
    }

    private function push(array $changes)
    {
        return $this->actingAs($this->owner)->postJson('/api/v1/app/sync/push', ['setup' => true, 'changes' => $changes])
            ->assertOk()
            ->assertJsonCount(0, 'failed');
    }

    private function insertProduct(array $extra = []): string
    {
        $id = (string) Str::uuid();
        $this->push([[
            'table_name' => 'products', 'operation' => 'INSERT', 'record_id' => $id,
            'payload' => [
                'id' => $id, 'name' => 'chicken pizza', 'selling_price' => 4500, 'is_active' => 1,
                'user_id' => $this->owner->id, 'store_id' => $this->store->id, ...$extra,
            ],
        ]]);

        return $id;
    }

    public function test_a_pushed_product_insert_keeps_the_menu_item_columns(): void
    {
        $id = $this->insertProduct(['track_stock' => 0, 'is_available' => 0, 'variant_group' => 'margherita', 'is_addon' => null, 'default_cost_price' => 1400]);

        $product = Product::findOrFail($id);
        $this->assertFalse($product->track_stock);
        $this->assertFalse($product->is_available);
        $this->assertSame('margherita', $product->variant_group);
        $this->assertNull($product->is_addon);
        $this->assertSame('1400.00', $product->default_cost_price);

        $zeroCostId = $this->insertProduct(['track_stock' => 0, 'default_cost_price' => 0]);
        $this->assertSame('0.00', Product::findOrFail($zeroCostId)->default_cost_price);

        $negativeCostId = $this->insertProduct(['track_stock' => 0, 'default_cost_price' => -25]);
        $this->assertNull(Product::findOrFail($negativeCostId)->default_cost_price);
    }

    public function test_a_product_pushed_without_the_new_columns_stores_null_for_each(): void
    {
        $id = $this->insertProduct();

        $row = DB::table('products')->where('id', $id)->first();
        $this->assertNull($row->track_stock);
        $this->assertNull($row->is_available);
        $this->assertNull($row->variant_group);
        $this->assertNull($row->is_addon);
    }

    public function test_a_pulled_product_carries_the_new_columns(): void
    {
        $id = $this->insertProduct(['is_available' => 0, 'variant_group' => 'margherita']);

        $pulled = collect($this->actingAs($this->owner)->postJson('/api/v1/app/sync/pull', ['setup' => true, 'last_synced' => []])
            ->assertOk()
            ->json('changes.products'))->firstWhere('id', $id);

        $this->assertNotNull($pulled);
        foreach (['track_stock', 'is_available', 'variant_group', 'is_addon', 'default_cost_price'] as $column) {
            $this->assertArrayHasKey($column, $pulled);
        }
        $this->assertSame('margherita', $pulled['variant_group']);
        $this->assertFalse((bool) $pulled['is_available']);
    }

    public function test_a_pushed_sale_item_keeps_its_product_name_snapshot(): void
    {
        $productId = $this->insertProduct();
        $saleId = (string) Str::uuid();
        $line = fn (string $id, array $extra) => [
            'table_name' => 'sale_items', 'operation' => 'INSERT', 'record_id' => $id,
            'payload' => ['id' => $id, 'sale_id' => $saleId, 'product_id' => $productId, 'quantity' => 1,
                'unit_price' => 4500, 'total_price' => 4500, ...$extra],
        ];

        $this->push([
            ['table_name' => 'sales', 'operation' => 'INSERT', 'record_id' => $saleId, 'payload' => [
                'id' => $saleId, 'user_id' => $this->owner->id, 'store_id' => $this->store->id,
                'total_amount' => 9000, 'amount_paid' => 9000, 'payment_method' => 'cash',
            ]],
            $line('line-named', ['product_name' => 'chicken pizza – Medium']),
            $line('line-legacy', []),
        ]);

        $this->assertSame('chicken pizza – Medium', DB::table('sale_items')->where('id', 'line-named')->value('product_name'));
        $this->assertNull(DB::table('sale_items')->where('id', 'line-legacy')->value('product_name'));
    }

    public function test_marking_a_product_unavailable_dirties_its_storefront(): void
    {
        $this->store->update(['online_store_enabled' => true]);
        $product = Product::create([
            'name' => 'chicken pizza', 'selling_price' => 4500, 'show_online' => false,
            'user_id' => $this->owner->id, 'store_id' => $this->store->id,
        ]);

        foreach ([['is_available' => false], ['strength' => 'Large']] as $change) {
            DB::table('stores')->update(['storefront_dirty_at' => null]);
            $product->update($change);
            $this->assertNotNull(DB::table('stores')->where('id', $this->store->id)->value('storefront_dirty_at'), json_encode($change));
        }
    }
}
