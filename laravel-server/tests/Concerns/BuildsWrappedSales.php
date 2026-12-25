<?php

namespace Tests\Concerns;

use App\Models\Store;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

trait BuildsWrappedSales
{
    protected function makeOwner(array $overrides = []): User
    {
        return User::create(array_merge([
            'first_name' => 'Ada', 'last_name' => 'Owner',
            'email' => 'wrapped-'.Str::random(8).'@example.com',
            'password' => bcrypt('password'), 'role' => 'store_owner',
        ], $overrides));
    }

    protected function makeStore(User $owner, string $name = 'Ada Stores', array $overrides = []): Store
    {
        return Store::create(array_merge([
            'user_id' => $owner->id, 'name' => $name,
            'store_slug' => 'wrapped-'.Str::random(8),
            'device_id' => 'WEB-WRAPPED-'.Str::random(8),
            'currency' => 'NGN',
        ], $overrides));
    }

    protected function makeProduct(Store $store, string $name): string
    {
        $id = (string) Str::uuid();
        DB::table('products')->insert([
            'id' => $id, 'store_id' => $store->id, 'user_id' => $store->user_id, 'name' => $name,
            'selling_price' => 1000, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    /**
     * @param  array<string, float>  $items  product id => quantity
     */
    protected function makeSale(Store $store, string $lagosTime, float $total, array $overrides = [], array $items = []): string
    {
        $id = (string) Str::uuid();
        $at = Carbon::parse($lagosTime, 'Africa/Lagos')->utc();
        DB::table('sales')->insert(array_merge([
            'id' => $id, 'store_id' => $store->id, 'transaction_number' => 'TXN-'.Str::upper(Str::random(10)),
            'cashier_id' => $store->user_id, 'total_amount' => $total, 'amount_paid' => $total,
            'payment_method' => 'cash', 'payment_status' => 'completed', 'created_at' => $at, 'updated_at' => $at,
        ], $overrides));

        foreach ($items as $productId => $quantity) {
            DB::table('sale_items')->insert([
                'id' => (string) Str::uuid(), 'sale_id' => $id, 'product_id' => $productId, 'quantity' => $quantity,
                'unit_price' => 100, 'total_price' => 100 * $quantity, 'cost_price' => 50,
                'created_at' => $at, 'updated_at' => $at,
            ]);
        }

        return $id;
    }

    protected function makeReturn(string $saleId, string $userId, float $refunded, array $overrides = []): void
    {
        DB::table('returns')->insert(array_merge([
            'id' => (string) Str::uuid(), 'sale_id' => $saleId, 'user_id' => $userId,
            'total_refunded' => $refunded, 'created_at' => now(), 'updated_at' => now(),
        ], $overrides));
    }
}
