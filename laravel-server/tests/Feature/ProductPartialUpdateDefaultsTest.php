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

/** A-455: a partial product UPDATE must not reset columns the payload does not carry. */
class ProductPartialUpdateDefaultsTest extends TestCase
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
            'first_name' => 'Partial', 'last_name' => 'Owner', 'email' => 'partial-update@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'admin',
        ]);
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Pizzeria', 'device_id' => 'WEB-PARTIAL']);
        $this->owner->update(['store_id' => $this->store->id]);
        DB::table('stores')->update(['store_type' => 'restaurant']);
    }

    private function seedProduct(array $extra = []): string
    {
        DB::table('products')->insert([
            'id' => 'pizza', 'store_id' => $this->store->id, 'user_id' => $this->owner->id, 'name' => 'chicken pizza',
            'selling_price' => 4000, 'is_active' => true, 'show_online' => true, 'pack_size' => '12', 'unit_of_measure' => 'box',
            '_version' => 3, 'created_at' => now(), 'updated_at' => now(), ...$extra,
        ]);

        return 'pizza';
    }

    private function seedMenuItem(): string
    {
        return $this->seedProduct([
            'track_stock' => false,
            'is_available' => false,
            'variant_group' => 'margherita',
            'default_cost_price' => 1400,
        ]);
    }

    private function push(string $operation, string $id, array $payload)
    {
        return $this->actingAs($this->owner)->postJson('/api/v1/app/sync/push', ['setup' => true, 'changes' => [[
            'table_name' => 'products', 'operation' => $operation, 'record_id' => $id, 'payload' => ['id' => $id, ...$payload],
        ]]])->assertOk()->assertJsonCount(0, 'failed');
    }

    private function fullRowWithoutPackColumns(array $extra = []): array
    {
        return [
            'name' => 'chicken pizza', 'selling_price' => 4000, 'is_active' => 1, 'show_online' => 1,
            'user_id' => $this->owner->id, 'store_id' => $this->store->id, '_version' => 3, ...$extra,
        ];
    }

    private function assertMenuColumnsUnchanged(Product $product): void
    {
        $this->assertFalse($product->track_stock);
        $this->assertFalse($product->is_available);
        $this->assertSame('margherita', $product->variant_group);
        $this->assertSame('1400.00', $product->default_cost_price);
    }

    public function test_a_partial_update_leaves_pack_size_and_unit_of_measure_alone(): void
    {
        $id = $this->seedProduct();

        $this->push('UPDATE', $id, ['show_online' => false, '_version' => 3]);

        $product = Product::findOrFail($id);
        $this->assertSame('12', (string) $product->pack_size);
        $this->assertSame('box', $product->unit_of_measure);
        $this->assertFalse($product->show_online);
    }

    public function test_a_partial_update_leaves_every_menu_item_column_alone(): void
    {
        $id = $this->seedMenuItem();

        $this->push('UPDATE', $id, ['selling_price' => 4500, '_version' => 3]);

        $product = Product::findOrFail($id);
        $this->assertSame('4500.00', $product->selling_price);
        $this->assertMenuColumnsUnchanged($product);
    }

    public function test_an_old_clients_full_row_resend_leaves_the_new_columns_alone(): void
    {
        $id = $this->seedMenuItem();

        $this->push('INSERT', $id, $this->fullRowWithoutPackColumns(['name' => 'chicken pizza resent']));

        $product = Product::findOrFail($id);
        $this->assertSame('chicken pizza resent', $product->name);
        $this->assertSame('12', (string) $product->pack_size);
        $this->assertSame('box', $product->unit_of_measure);
        $this->assertMenuColumnsUnchanged($product);
        $this->assertSame(1, Product::withTrashed()->count());
    }

    public function test_an_explicit_blank_pack_size_is_filled_not_kept(): void
    {
        $id = $this->seedProduct();

        $this->push('INSERT', $id, $this->fullRowWithoutPackColumns(['pack_size' => '']));

        $this->assertSame('1', (string) Product::findOrFail($id)->pack_size);
        $this->assertSame('box', Product::findOrFail($id)->unit_of_measure);
    }

    public function test_a_stale_full_row_resend_with_null_flags_does_not_reset_them(): void
    {
        $id = $this->seedMenuItem();

        $this->push('INSERT', $id, $this->fullRowWithoutPackColumns(['track_stock' => null, 'is_available' => null, '_version' => 2]));

        $this->assertMenuColumnsUnchanged(Product::findOrFail($id));
    }

    public function test_an_insert_without_pack_size_still_gets_the_defaults(): void
    {
        $id = (string) Str::uuid();

        $this->push('INSERT', $id, ['name' => 'garlic bread', 'selling_price' => 1500, 'is_active' => 1,
            'user_id' => $this->owner->id, 'store_id' => $this->store->id]);

        $product = Product::findOrFail($id);
        $this->assertSame('1', (string) $product->pack_size);
        $this->assertSame('piece', $product->unit_of_measure);
    }

    public function test_an_explicit_zero_flag_is_not_turned_into_a_default(): void
    {
        $id = $this->seedProduct();

        $this->push('UPDATE', $id, ['is_available' => 0, '_version' => 3]);

        $this->assertFalse(Product::findOrFail($id)->is_available);
    }
}
