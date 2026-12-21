<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class SyncPushImportedBatchesTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Store $store;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::create([
            'first_name' => 'Owner',
            'last_name' => 'Import',
            'email' => 'owner-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'admin',
        ]);
        $this->store = Store::create([
            'user_id' => $this->owner->id,
            'name' => 'Import Store',
            'slug' => 'import-store-'.uniqid(),
            'device_id' => 'WEB-IMP',
            'currency' => 'NGN',
        ]);
        $this->owner->update(['store_id' => $this->store->id]);

        \App\Models\SystemConfig::setVal('subscription_plans', [
            'tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]],
        ]);

        $this->withoutMiddleware();
    }

    private function productChange(string $productId, string $storeId): array
    {
        return [
            'table_name' => 'products',
            'operation' => 'INSERT',
            'record_id' => $productId,
            'payload' => [
                'id' => $productId,
                'store_id' => $storeId,
                'user_id' => $this->owner->id,
                'name' => 'amoxil 500mg',
                'selling_price' => 1200,
                '_version' => 1,
                'created_at' => now()->toDateTimeString(),
                'updated_at' => now()->toDateTimeString(),
            ],
        ];
    }

    private function batchChange(string $batchId, string $productId, string $storeId, string $batchNumber, int $payloadQty = 999): array
    {
        return [
            'table_name' => 'stock_batches',
            'operation' => 'INSERT',
            'record_id' => $batchId,
            'payload' => [
                'id' => $batchId,
                'product_id' => $productId,
                'store_id' => $storeId,
                'batch_number' => $batchNumber,
                'quantity' => $payloadQty,
                'cost_price' => 800,
                'is_active' => 1,
                '_version' => 1,
                'created_at' => now()->toDateTimeString(),
                'updated_at' => now()->toDateTimeString(),
            ],
        ];
    }

    private function movementChange(string $movementId, string $batchId, string $productId, string $storeId, int $quantity): array
    {
        return [
            'table_name' => 'stock_movements',
            'operation' => 'INSERT',
            'record_id' => $movementId,
            'payload' => [
                'id' => $movementId,
                'stock_batch_id' => $batchId,
                'product_id' => $productId,
                'store_id' => $storeId,
                'quantity' => $quantity,
                'movement_type' => 'purchase',
                'reference_type' => 'import',
                'performed_by' => $this->owner->id,
                'created_at' => now()->toDateTimeString(),
                'updated_at' => now()->toDateTimeString(),
            ],
        ];
    }

    private function pushChanges(array $changes)
    {
        foreach ($changes as $i => &$change) {
            $change['id'] = $i + 1;
        }

        return $this->actingAs($this->owner)->postJson('/api/v1/app/sync/push', [
            'setup' => true,
            'changes' => $changes,
        ]);
    }

    public function test_one_push_with_product_three_distinct_batches_and_movements_succeeds(): void
    {
        $productId = (string) Str::uuid();
        $b1 = (string) Str::uuid();
        $b2 = (string) Str::uuid();
        $b3 = (string) Str::uuid();

        $response = $this->pushChanges([
            $this->productChange($productId, $this->store->id),
            $this->batchChange($b1, $productId, $this->store->id, 'Opening Stock'),
            $this->batchChange($b2, $productId, $this->store->id, 'Opening Stock 2'),
            $this->batchChange($b3, $productId, $this->store->id, 'Opening Stock 3'),
            $this->movementChange((string) Str::uuid(), $b1, $productId, $this->store->id, 10),
            $this->movementChange((string) Str::uuid(), $b2, $productId, $this->store->id, 5),
            $this->movementChange((string) Str::uuid(), $b3, $productId, $this->store->id, 7),
        ]);

        $response->assertStatus(200)->assertJsonPath('failed', []);

        $this->assertSame(10, (int) DB::table('stock_batches')->where('id', $b1)->value('quantity'));
        $this->assertSame(5, (int) DB::table('stock_batches')->where('id', $b2)->value('quantity'));
        $this->assertSame(7, (int) DB::table('stock_batches')->where('id', $b3)->value('quantity'));
        $this->assertSame(
            [$this->store->id, $this->store->id, $this->store->id],
            DB::table('stock_batches')->whereIn('id', [$b1, $b2, $b3])->pluck('store_id')->all(),
        );
    }

    public function test_batches_in_one_push_and_movements_in_next_push_succeed(): void
    {
        $productId = (string) Str::uuid();
        $b1 = (string) Str::uuid();
        $b2 = (string) Str::uuid();
        $b3 = (string) Str::uuid();

        $this->pushChanges([
            $this->productChange($productId, $this->store->id),
            $this->batchChange($b1, $productId, $this->store->id, 'Opening Stock'),
            $this->batchChange($b2, $productId, $this->store->id, 'Opening Stock 2'),
            $this->batchChange($b3, $productId, $this->store->id, 'Opening Stock 3'),
        ])->assertStatus(200)->assertJsonPath('failed', []);

        $this->pushChanges([
            $this->movementChange((string) Str::uuid(), $b1, $productId, $this->store->id, 10),
            $this->movementChange((string) Str::uuid(), $b2, $productId, $this->store->id, 5),
            $this->movementChange((string) Str::uuid(), $b3, $productId, $this->store->id, 7),
        ])->assertStatus(200)->assertJsonPath('failed', []);

        $this->assertSame(10, (int) DB::table('stock_batches')->where('id', $b1)->value('quantity'));
        $this->assertSame(5, (int) DB::table('stock_batches')->where('id', $b2)->value('quantity'));
        $this->assertSame(7, (int) DB::table('stock_batches')->where('id', $b3)->value('quantity'));
    }

    public function test_two_batches_with_same_batch_number_both_land_after_index_relaxation(): void
    {
        $productId = (string) Str::uuid();
        $b1 = (string) Str::uuid();
        $b2 = (string) Str::uuid();

        $response = $this->pushChanges([
            $this->productChange($productId, $this->store->id),
            $this->batchChange($b1, $productId, $this->store->id, 'Opening Stock'),
            $this->batchChange($b2, $productId, $this->store->id, 'Opening Stock'),
            $this->movementChange((string) Str::uuid(), $b1, $productId, $this->store->id, 10),
            $this->movementChange((string) Str::uuid(), $b2, $productId, $this->store->id, 5),
        ]);

        $response->assertStatus(200)->assertJsonPath('failed', []);
        $this->assertSame(10, (int) DB::table('stock_batches')->where('id', $b1)->value('quantity'));
        $this->assertSame(5, (int) DB::table('stock_batches')->where('id', $b2)->value('quantity'));
    }

    public function test_po_partial_receipts_with_repeated_batch_number_both_land(): void
    {
        $productId = (string) Str::uuid();
        $b1 = (string) Str::uuid();
        $b2 = (string) Str::uuid();

        $response = $this->pushChanges([
            $this->productChange($productId, $this->store->id),
            $this->batchChange($b1, $productId, $this->store->id, 'PO-ABCD'),
            $this->batchChange($b2, $productId, $this->store->id, 'PO-ABCD'),
            $this->movementChange((string) Str::uuid(), $b1, $productId, $this->store->id, 12),
            $this->movementChange((string) Str::uuid(), $b2, $productId, $this->store->id, 8),
        ]);

        $response->assertStatus(200)->assertJsonPath('failed', []);
        $this->assertSame(12, (int) DB::table('stock_batches')->where('id', $b1)->value('quantity'));
        $this->assertSame(8, (int) DB::table('stock_batches')->where('id', $b2)->value('quantity'));
    }

    public function test_batch_for_another_stores_product_is_refused(): void
    {
        $otherOwner = User::create([
            'first_name' => 'Other',
            'last_name' => 'Owner',
            'email' => 'other-'.uniqid().'@dumosrx.com',
            'password' => bcrypt('password'),
            'role' => 'admin',
        ]);
        $otherStore = Store::create([
            'user_id' => $otherOwner->id,
            'name' => 'Other Store',
            'slug' => 'other-store-'.uniqid(),
            'device_id' => 'WEB-OTH',
            'currency' => 'NGN',
        ]);
        $otherProductId = (string) Str::uuid();
        DB::table('products')->insert([
            'id' => $otherProductId,
            'store_id' => $otherStore->id,
            'user_id' => $otherOwner->id,
            'name' => 'other product',
            'selling_price' => 500,
            '_version' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $batchId = (string) Str::uuid();
        $response = $this->pushChanges([
            $this->batchChange($batchId, $otherProductId, $otherStore->id, 'Opening Stock'),
        ]);

        $response->assertStatus(200);
        $this->assertNotEmpty($response->json('failed'));
        $this->assertNull(DB::table('stock_batches')->where('id', $batchId)->first());
    }
}
