<?php

namespace Tests\Feature\Units;

use App\Models\PermissionGroup;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\StockMovement;
use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

abstract class UnitSyncTestCase extends TestCase
{
    use RefreshDatabase;

    protected User $owner;

    protected Store $storeA;

    protected Store $storeB;

    protected Product $phoneA;

    protected Product $phoneB;

    protected StockBatch $batchA;

    protected StockBatch $batchB;

    protected function setUp(): void
    {
        parent::setUp();
        SystemConfig::setVal('subscription_plans', ['tiers' => ['free' => ['features' => ['cloud_sync' => true], 'limits' => ['stores' => -1]]]]);
        $this->withoutMiddleware();

        $this->owner = User::create(['first_name' => 'Owner', 'last_name' => 'T', 'email' => 'owner-'.Str::random(5).'@dumosrx.com', 'password' => bcrypt('x'), 'role' => 'store_owner']);
        $this->storeA = Store::create(['user_id' => $this->owner->id, 'name' => 'A', 'store_slug' => 'a-'.Str::random(5), 'device_id' => 'WEB-A'.Str::random(3)]);
        $this->storeB = Store::create(['user_id' => $this->owner->id, 'name' => 'B', 'store_slug' => 'b-'.Str::random(5), 'device_id' => 'WEB-B'.Str::random(3)]);
        [$this->phoneA, $this->batchA] = $this->stocked($this->storeA, 3);
        [$this->phoneB, $this->batchB] = $this->stocked($this->storeB, 3);
    }

    protected function stocked(Store $store, int $quantity): array
    {
        $product = Product::create(['user_id' => $this->owner->id, 'store_id' => $store->id, 'name' => 'Phone X', 'selling_price' => 100000, 'unit_tracking' => 'imei']);
        $batch = StockBatch::create(['product_id' => $product->id, 'store_id' => $store->id, 'batch_number' => 'B-'.Str::random(4), 'quantity' => $quantity, 'cost_price' => 80000]);
        StockMovement::create(['stock_batch_id' => $batch->id, 'product_id' => $product->id, 'store_id' => $store->id, 'movement_type' => 'purchase', 'quantity' => $quantity, 'performed_by' => $this->owner->id]);

        return [$product, $batch];
    }

    protected function staff(string $role, array $permissions, ?Store $store = null): User
    {
        $store ??= $this->storeA;
        $group = PermissionGroup::create(['store_id' => $store->id, 'name' => $role, 'based_on_role' => $role, 'permissions' => $permissions]);

        return User::create(['first_name' => ucfirst($role), 'last_name' => 'T', 'email' => $role.'-'.Str::random(5).'@dumosrx.com', 'password' => bcrypt('x'), 'role' => $role, 'store_id' => $store->id, 'permission_group_id' => $group->id]);
    }

    protected function unitRow(Store $store, array $overrides = []): array
    {
        $isA = $store->id === $this->storeA->id;

        return array_merge([
            'id' => (string) Str::uuid(),
            'store_id' => $store->id,
            'product_id' => ($isA ? $this->phoneA : $this->phoneB)->id,
            'stock_batch_id' => ($isA ? $this->batchA : $this->batchB)->id,
            'imei_1' => '490154203237518',
            'registered_via' => 'stock',
            'created_at' => now()->toIso8601String(),
        ], $overrides);
    }

    protected function movementRow(Store $store, string $unitId, int $quantity, array $overrides = []): array
    {
        $isA = $store->id === $this->storeA->id;

        return array_merge([
            'id' => (string) Str::uuid(),
            'store_id' => $store->id,
            'product_id' => ($isA ? $this->phoneA : $this->phoneB)->id,
            'stock_batch_id' => ($isA ? $this->batchA : $this->batchB)->id,
            'inventory_unit_id' => $unitId,
            'movement_type' => $quantity < 0 ? 'sale' : 'return',
            'quantity' => $quantity,
            'reference_id' => (string) Str::uuid(),
            'reference_type' => 'sale',
            'movement_date' => now()->toIso8601String(),
        ], $overrides);
    }

    /** @param list<array{0: string, 1: array}> $rows [table, payload] */
    protected function push(Store $store, array $rows, ?User $as = null, string $operation = 'INSERT', ?string $version = '0.0.44'): TestResponse
    {
        $changes = array_map(fn ($r) => ['table_name' => $r[0], 'operation' => $r[2] ?? $operation, 'record_id' => $r[1]['id'], 'payload' => $r[1]], $rows);

        return $this->flushHeaders()->actingAs($as ?? $this->owner)
            ->withHeaders(array_filter(['X-Store-Id' => $store->id, 'X-Device-Id' => 'DRX-T', 'X-App-Version' => $version]))
            ->postJson('/api/v1/app/sync/push', ['changes' => $changes]);
    }
}
