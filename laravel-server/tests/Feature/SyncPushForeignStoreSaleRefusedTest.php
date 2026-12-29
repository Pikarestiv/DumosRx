<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** A device relinked to another account must not deliver the old store's queued sales into the new account. */
class SyncPushForeignStoreSaleRefusedTest extends TestCase
{
    use RefreshDatabase;

    private User $oldOwner;

    private Store $oldStore;

    private User $newOwner;

    private Store $newStore;

    protected function setUp(): void
    {
        parent::setUp();

        SystemConfig::setVal('subscription_plans', [
            'tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]],
        ]);
        $this->withoutMiddleware();

        [$this->oldOwner, $this->oldStore] = $this->makeTenant('old');
        [$this->newOwner, $this->newStore] = $this->makeTenant('new');
        DB::table('products')->insert([
            'id' => 'old-product', 'store_id' => $this->oldStore->id, 'user_id' => $this->oldOwner->id, 'name' => 'Paracetamol',
            'selling_price' => 1500, '_version' => 1, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function makeTenant(string $slug): array
    {
        $owner = User::create([
            'first_name' => ucfirst($slug), 'last_name' => 'Owner', 'email' => $slug.'-owner@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'admin',
        ]);
        $store = Store::create([
            'user_id' => $owner->id, 'name' => ucfirst($slug).' Shop', 'slug' => $slug.'-shop',
            'device_id' => 'WEB-'.strtoupper($slug), 'currency' => 'NGN',
        ]);
        $owner->update(['store_id' => $store->id]);

        return [$owner, $store];
    }

    private function queuedSale(string $id): array
    {
        $at = now()->toIso8601String();

        return [
            ['table_name' => 'sales', 'operation' => 'INSERT', 'record_id' => $id, 'payload' => [
                'id' => $id, 'store_id' => $this->oldStore->id, 'user_id' => $this->oldOwner->id,
                'transaction_number' => 'TXN-'.$id, 'subtotal' => 1500, 'total_amount' => 1500, 'amount_paid' => 1500,
                'payment_method' => 'cash', 'cashier_id' => $this->oldOwner->id, 'created_at' => $at, 'updated_at' => $at,
            ]],
            ['table_name' => 'sale_items', 'operation' => 'INSERT', 'record_id' => $id.'-line', 'payload' => [
                'id' => $id.'-line', 'sale_id' => $id, 'product_id' => 'old-product', 'quantity' => 1,
                'unit_price' => 1500, 'total_price' => 1500, 'created_at' => $at, 'updated_at' => $at,
            ]],
        ];
    }

    public function test_the_new_accounts_token_cannot_push_a_sale_stamped_with_the_old_store(): void
    {
        foreach (['old-sale-a' => $this->oldStore->id, 'old-sale-b' => $this->newStore->id] as $saleId => $claimedStore) {
            $response = $this->actingAs($this->newOwner)
                ->withHeader('X-Store-Id', $claimedStore)
                ->postJson('/api/v1/app/sync/push', ['changes' => $this->queuedSale($saleId)]);

            $response->assertOk();
            $this->assertSame('permission_denied', collect($response->json('failed'))->firstWhere('record_id', $saleId)['reason']);
            $this->assertContains($saleId.'-line', collect($response->json('failed'))->pluck('record_id')->all());
        }
        $this->assertSame(0, DB::table('sales')->count());
        $this->assertSame(0, DB::table('sale_items')->count());
    }

    public function test_the_old_accounts_own_token_still_delivers_the_same_sale(): void
    {
        $response = $this->actingAs($this->oldOwner)
            ->withHeader('X-Store-Id', $this->oldStore->id)
            ->postJson('/api/v1/app/sync/push', ['changes' => $this->queuedSale('old-sale-2')]);

        $response->assertOk()->assertJsonCount(0, 'failed');
        $this->assertSame($this->oldStore->id, DB::table('sales')->where('id', 'old-sale-2')->value('store_id'));
    }
}
