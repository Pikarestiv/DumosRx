<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SyncPushDuplicateReasonTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_row_refused_by_a_unique_key_reports_duplicate_without_sql_text(): void
    {
        \App\Models\SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]]]);
        $this->withoutMiddleware();
        $owner = User::create(['first_name' => 'Dup', 'last_name' => 'Owner', 'email' => 'dup-reason@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'admin']);
        $store = Store::create(['user_id' => $owner->id, 'name' => 'Dup', 'device_id' => 'WEB-DUP']);
        $owner->update(['store_id' => $store->id]);
        $sale = fn (string $id) => ['table_name' => 'sales', 'operation' => 'INSERT', 'record_id' => $id, 'payload' => [
            'id' => $id, 'transaction_number' => 'TXN-DUP-1', 'subtotal' => 10, 'total_amount' => 10, 'amount_paid' => 10,
            'payment_method' => 'cash', 'cashier_id' => $owner->id, 'created_at' => now()->toDateTimeString(), 'updated_at' => now()->toDateTimeString(),
        ]];

        $response = $this->actingAs($owner)->postJson('/api/v1/app/sync/push', ['setup' => true, 'changes' => [$sale('sale-a'), $sale('sale-b')]])->assertOk();

        $this->assertSame([['table_name' => 'sales', 'record_id' => 'sale-b', 'reason' => 'duplicate']], array_map(
            fn ($f) => ['table_name' => $f['table_name'], 'record_id' => $f['record_id'], 'reason' => $f['reason']],
            $response->json('failed'),
        ));
    }
}
