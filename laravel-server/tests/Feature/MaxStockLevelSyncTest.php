<?php

namespace Tests\Feature;

use App\Models\Store;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Sync\PushPayloadNormalizer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\TestCase;

class MaxStockLevelSyncTest extends TestCase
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
            'first_name' => 'Nest', 'last_name' => 'Owner', 'email' => 'max-stock@dumosrx.com',
            'password' => bcrypt('password'), 'role' => 'admin',
        ]);
        $this->store = Store::create(['user_id' => $this->owner->id, 'name' => 'Nest Pharmacy', 'device_id' => 'WEB-MAX-STOCK']);
        $this->owner->update(['store_id' => $this->store->id]);
    }

    private function push(string $operation, string $id, array $payload): void
    {
        $this->actingAs($this->owner)->postJson('/api/v1/app/sync/push', ['setup' => true, 'changes' => [[
            'table_name' => 'products', 'operation' => $operation, 'record_id' => $id,
            'payload' => ['id' => $id, ...$payload],
        ]]])->assertOk()->assertJsonCount(0, 'failed');
    }

    private function insertProduct(array $extra = []): string
    {
        $id = (string) Str::uuid();
        $this->push('INSERT', $id, [
            'name' => 'amoxil 500mg', 'selling_price' => 1200, 'reorder_level' => 10, 'is_active' => 1,
            'user_id' => $this->owner->id, 'store_id' => $this->store->id, ...$extra,
        ]);

        return $id;
    }

    private function maxStockLevel(string $id): mixed
    {
        return DB::table('products')->where('id', $id)->value('max_stock_level');
    }

    public function test_a_pushed_product_keeps_its_maximum_stock_level(): void
    {
        $this->assertSame(60, (int) $this->maxStockLevel($this->insertProduct(['max_stock_level' => 60])));
        $this->assertSame(0, (int) $this->maxStockLevel($this->insertProduct(['max_stock_level' => '0'])));
    }

    public function test_a_product_push_still_syncs_before_the_column_migration_has_run(): void
    {
        Schema::dropColumns('products', 'max_stock_level');
        PushPayloadNormalizer::forgetSchema();

        try {
            $id = $this->insertProduct(['max_stock_level' => 60]);

            $this->assertSame('amoxil 500mg', DB::table('products')->where('id', $id)->value('name'));
        } finally {
            Schema::table('products', fn ($table) => $table->unsignedInteger('max_stock_level')->nullable()->after('reorder_level'));
            PushPayloadNormalizer::forgetSchema();
        }
    }

    public function test_an_old_client_push_without_the_column_stores_null(): void
    {
        $this->assertNull($this->maxStockLevel($this->insertProduct()));
    }

    public function test_an_old_client_update_without_the_column_keeps_the_stored_maximum(): void
    {
        $id = $this->insertProduct(['max_stock_level' => 60]);

        $this->push('UPDATE', $id, ['name' => 'amoxil 500mg caps', 'selling_price' => 1300, 'reorder_level' => 12]);

        $this->assertSame(60, (int) $this->maxStockLevel($id));
        $this->assertSame(12, (int) DB::table('products')->where('id', $id)->value('reorder_level'));
    }

    public function test_a_blank_negative_or_non_numeric_maximum_is_stored_as_null(): void
    {
        foreach (['', -5, 'lots', 12.5] as $raw) {
            $this->assertNull($this->maxStockLevel($this->insertProduct(['max_stock_level' => $raw])), json_encode($raw));
        }
    }

    public function test_clearing_the_maximum_on_update_stores_null(): void
    {
        $id = $this->insertProduct(['max_stock_level' => 60]);

        $this->push('UPDATE', $id, ['max_stock_level' => null]);

        $this->assertNull($this->maxStockLevel($id));
    }

    public function test_a_pulled_product_carries_its_maximum_stock_level(): void
    {
        $id = $this->insertProduct(['max_stock_level' => 60]);

        $pulled = collect($this->actingAs($this->owner)->postJson('/api/v1/app/sync/pull', ['setup' => true, 'last_synced' => []])
            ->assertOk()
            ->json('changes.products'))->firstWhere('id', $id);

        $this->assertNotNull($pulled);
        $this->assertSame(60, (int) $pulled['max_stock_level']);
    }
}
