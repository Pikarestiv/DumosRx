<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class SyncPushLockOrderTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_push_locks_its_movement_batches_before_writing_any_row_that_references_them(): void
    {
        Schema::disableForeignKeyConstraints();
        \App\Models\SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]]]);
        $this->withoutMiddleware();
        $owner = User::create(['first_name' => 'Lock', 'last_name' => 'Owner', 'email' => 'lock-order@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'admin']);
        $store = Store::create(['user_id' => $owner->id, 'name' => 'Lock', 'device_id' => 'WEB-LOCK']);
        $owner->update(['store_id' => $store->id]);
        DB::table('products')->insert(['id' => 'p1', 'store_id' => $store->id, 'user_id' => $owner->id, 'name' => 'P', 'selling_price' => 10, '_version' => 1, 'created_at' => now(), 'updated_at' => now()]);
        DB::table('stock_batches')->insert(['id' => 'batch-1', 'product_id' => 'p1', 'batch_number' => 'B1', 'quantity' => 5, 'cost_price' => 5, '_version' => 1, 'created_at' => now(), 'updated_at' => now()]);
        $at = now()->toDateTimeString();
        $changes = [
            ['table_name' => 'sales', 'operation' => 'INSERT', 'record_id' => 's1', 'payload' => ['id' => 's1', 'transaction_number' => 'TXN-L1', 'subtotal' => 10, 'total_amount' => 10, 'amount_paid' => 10, 'payment_method' => 'cash', 'cashier_id' => $owner->id, 'created_at' => $at, 'updated_at' => $at]],
            ['table_name' => 'sale_items', 'operation' => 'INSERT', 'record_id' => 'i1', 'payload' => ['id' => 'i1', 'sale_id' => 's1', 'product_id' => 'p1', 'stock_batch_id' => 'batch-1', 'quantity' => 1, 'unit_price' => 10, 'total_price' => 10, 'created_at' => $at, 'updated_at' => $at]],
            ['table_name' => 'stock_movements', 'operation' => 'INSERT', 'record_id' => 'm1', 'payload' => ['id' => 'm1', 'stock_batch_id' => 'batch-1', 'product_id' => 'p1', 'quantity' => -1, 'movement_type' => 'sale', 'reference_type' => 'sale', 'reference_id' => 's1', 'performed_by' => $owner->id, 'created_at' => $at, 'updated_at' => $at]],
        ];

        $sql = [];
        DB::listen(function ($q) use (&$sql) {
            $sql[] = strtolower($q->sql);
        });
        $this->actingAs($owner)->postJson('/api/v1/app/sync/push', ['setup' => true, 'changes' => $changes])->assertOk()->assertJsonCount(0, 'failed');

        $first = fn (string $needle) => array_key_first(array_filter($sql, fn ($q) => str_contains($q, $needle)));
        $this->assertNotNull($first('insert into "sales"'));
        $this->assertLessThan($first('insert into "sales"'), $first('from "stock_batches" where "id" in'));
        $this->assertSame(4.0, (float) DB::table('stock_batches')->where('id', 'batch-1')->value('quantity'));
    }

    public function test_the_till_is_recorded_outside_the_push_transaction_so_its_store_lock_is_not_held_through_the_push(): void
    {
        \App\Models\SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]]]);
        $this->withoutMiddleware();
        $owner = User::create(['first_name' => 'Till', 'last_name' => 'Owner', 'email' => 'till-record@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'admin']);
        $store = Store::create(['user_id' => $owner->id, 'name' => 'Till', 'device_id' => 'WEB-TILL']);
        $owner->update(['store_id' => $store->id]);
        $entry = DB::transactionLevel();
        $levels = [];
        DB::listen(function ($q) use (&$levels) {
            if (str_starts_with(strtolower($q->sql), 'insert into "user_devices"')) {
                $levels[] = DB::transactionLevel();
            }
        });

        $this->actingAs($owner)->withHeaders(['X-Device-Id' => 'DRX-NEW', 'X-Store-Id' => $store->id])
            ->postJson('/api/v1/app/sync/push', ['setup' => true, 'changes' => []])->assertOk();

        $this->assertSame([$entry + 1], $levels, 'updateOrCreate adds one savepoint; the push transaction must not wrap it');
    }
}
