<?php

namespace Tests\Feature\Catalog;

use App\Models\Product;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\AssertionFailedError;
use Tests\Concerns\AssertsStoreTablesUntouched;
use Tests\TestCase;

class ReadOnlyGuardTest extends TestCase
{
    use AssertsStoreTablesUntouched;
    use RefreshDatabase;

    private function product(): Product
    {
        $owner = User::create(['first_name' => 'Owner', 'last_name' => 'A', 'email' => 'owner@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'store_owner']);

        return Product::create(['user_id' => $owner->id, 'name' => 'Paracetamol 500mg', 'selling_price' => 100]);
    }

    public function test_guard_covers_every_manifest_table(): void
    {
        $tables = $this->guardedStoreTables();

        $this->assertNotEmpty($tables);
        $this->assertContains('products', $tables);
        $this->assertContains('stock_batches', $tables);
        $this->assertContains('stores', $tables);
        $this->assertContains('activity_logs', $tables);
        $this->assertNotContains('catalog_audit_logs', $tables);
    }

    public function test_helper_detects_a_write(): void
    {
        $product = $this->product();

        $this->expectException(AssertionFailedError::class);

        $this->assertStoreTablesUntouched(function () use ($product) {
            $this->travel(1)->minutes();
            Product::whereKey($product->id)->update(['updated_at' => now()]);
        });
    }

    public function test_helper_detects_a_delete(): void
    {
        $product = $this->product();

        $this->expectException(AssertionFailedError::class);

        $this->assertStoreTablesUntouched(fn () => $product->forceDelete());
    }

    public function test_helper_detects_a_change_to_a_non_utf8_value(): void
    {
        $product = $this->product();
        DB::table('products')->where('id', $product->id)->update(['name' => "\xB1\xB2"]);

        $this->expectException(AssertionFailedError::class);

        $this->assertStoreTablesUntouched(
            fn () => DB::table('products')->where('id', $product->id)->update(['name' => "\xB3\xB4"])
        );
    }

    public function test_helper_detects_an_insert(): void
    {
        $this->expectException(AssertionFailedError::class);

        $this->assertStoreTablesUntouched(fn () => $this->product());
    }

    public function test_helper_passes_for_noop(): void
    {
        $this->product();

        $this->assertStoreTablesUntouched(fn () => Product::count());
    }
}
