<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\Store;
use App\Models\User;
use App\Services\Sync\SyncWriteAuthorizer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class SyncLineReferenceGuardTest extends TestCase
{
    use RefreshDatabase;

    private Store $store;

    private Product $product;

    protected function setUp(): void
    {
        parent::setUp();

        $owner = User::create([
            'first_name' => 'Test', 'last_name' => 'Owner', 'email' => 'owner-'.Str::uuid().'@dumosrx.com',
            'email_verified_at' => now(), 'password' => bcrypt('password'), 'role' => 'store_owner', 'is_active' => true,
        ]);
        $this->store = Store::create([
            'user_id' => $owner->id, 'name' => 'Resto', 'store_type' => 'restaurant',
            'store_slug' => 'resto-'.Str::lower(Str::random(6)), 'device_id' => 'DEV-'.Str::upper(Str::random(8)),
        ]);
        $this->product = Product::create([
            'store_id' => $this->store->id, 'user_id' => $owner->id, 'name' => 'Pizza', 'selling_price' => 100, '_version' => 1,
        ]);
    }

    private function makeSale(): Sale
    {
        return Sale::create([
            'cashier_id' => $this->store->user_id, 'store_id' => $this->store->id,
            'subtotal' => 100, 'total_amount' => 100, 'amount_paid' => 100,
            'payment_method' => 'cash', 'payment_status' => 'completed', 'transaction_date' => now(),
        ]);
    }

    private function makeLine(Sale $sale): SaleItem
    {
        return SaleItem::create([
            'sale_id' => $sale->id, 'product_id' => $this->product->id,
            'quantity' => 1, 'unit_price' => 100, 'total_price' => 100,
        ]);
    }

    private function allows(string $table, array $payload): bool
    {
        return app(SyncWriteAuthorizer::class)->authorizeInsertTarget($table, $payload, [$this->store->id]);
    }

    public function test_a_child_line_may_name_a_parent_line_of_its_own_sale(): void
    {
        $sale = $this->makeSale();
        $parent = $this->makeLine($sale);

        $this->assertTrue($this->allows('sale_items', ['id' => (string) Str::uuid(), 'sale_id' => $sale->id, 'parent_line_id' => $parent->id]));
    }

    public function test_a_child_line_may_name_a_parent_that_has_not_arrived_yet(): void
    {
        $sale = $this->makeSale();

        $this->assertTrue($this->allows('sale_items', ['id' => (string) Str::uuid(), 'sale_id' => $sale->id, 'parent_line_id' => (string) Str::uuid()]));
    }

    public function test_a_child_line_may_not_name_a_parent_line_of_another_sale(): void
    {
        $otherParent = $this->makeLine($this->makeSale());
        $sale = $this->makeSale();

        $this->assertFalse($this->allows('sale_items', ['id' => (string) Str::uuid(), 'sale_id' => $sale->id, 'parent_line_id' => $otherParent->id]));
    }

    public function test_a_return_line_may_not_name_a_sale_line_of_another_sale(): void
    {
        $sale = $this->makeSale();
        $otherLine = $this->makeLine($this->makeSale());
        $returnId = (string) Str::uuid();
        DB::table('returns')->insert([
            'id' => $returnId, 'sale_id' => $sale->id, 'user_id' => $this->store->user_id,
            'total_refunded' => 10, 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->assertFalse($this->allows('return_items', ['id' => (string) Str::uuid(), 'return_id' => $returnId, 'sale_item_id' => $otherLine->id]));
        $this->assertTrue($this->allows('return_items', ['id' => (string) Str::uuid(), 'return_id' => $returnId, 'sale_item_id' => $this->makeLine($sale)->id]));
    }
}
