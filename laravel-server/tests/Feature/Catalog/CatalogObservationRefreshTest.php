<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogRefreshState;
use App\Models\Product;
use App\Models\Store;
use App\Models\User;
use App\Services\Catalog\CatalogMatchService;
use App\Services\Catalog\CatalogObservationRefresher;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\Concerns\AssertsStoreTablesUntouched;
use Tests\TestCase;

class CatalogObservationRefreshTest extends TestCase
{
    use AssertsStoreTablesUntouched;
    use RefreshDatabase;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        config(['catalog.refresh_enabled' => true]);
        $this->owner = User::create(['first_name' => 'Owner', 'last_name' => 'A', 'email' => 'owner@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'store_owner']);
    }

    private function store(string $slug): Store
    {
        return Store::create(['user_id' => $this->owner->id, 'name' => $slug, 'store_slug' => $slug, 'device_id' => 'WEB-'.$slug]);
    }

    private function product(Store $store, array $attributes = []): Product
    {
        return Product::create($attributes + [
            'user_id' => $this->owner->id,
            'store_id' => $store->id,
            'name' => 'Paracetamol 500mg',
            'strength' => '500mg',
            'barcode' => '6001234567890',
            'selling_price' => 150,
            'default_cost_price' => 90,
        ]);
    }

    private function refresh(bool $reconcile = false)
    {
        return app(CatalogObservationRefresher::class)->refresh($reconcile);
    }

    private function observation(Store $store, Product $product): ?CatalogObservation
    {
        return CatalogObservation::where('store_id', $store->id)->where('store_product_id', $product->id)->first();
    }

    public function test_new_product_creates_observation(): void
    {
        $store = $this->store('a');
        $product = $this->product($store, ['manufacturer' => 'GSK', 'nafdac_number' => 'A4-1234']);

        $this->refresh();

        $observation = $this->observation($store, $product);
        $this->assertSame('Paracetamol 500mg', $observation->name);
        $this->assertSame('GSK', $observation->manufacturer);
        $this->assertSame('A4-1234', $observation->nafdac_number);
        $this->assertSame('6001234567890', $observation->barcode);
        $this->assertNull($observation->removed_at);
        $this->assertSame(64, strlen($observation->fingerprint));
        $this->assertNotNull(CatalogRefreshState::find($store->id)->watermark_at);
    }

    public function test_observation_holds_the_widest_store_values(): void
    {
        $store = $this->store('a');
        $product = $this->product($store, [
            'barcode' => str_repeat('9', 191), 'dosage_form' => str_repeat('f', 255), 'nafdac_number' => str_repeat('n', 255),
        ]);

        $this->refresh();

        $observation = $this->observation($store, $product);
        $this->assertSame(str_repeat('9', 191), $observation->barcode);
        $this->assertSame(str_repeat('f', 255), $observation->dosage_form);
        $this->assertSame(str_repeat('n', 255), $observation->nafdac_number);
    }

    public function test_name_change_with_null_updated_at_is_caught_by_reconcile(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh();

        DB::table('products')->where('id', $product->id)->update(['name' => 'Panadol Extra', 'updated_at' => null]);

        $this->assertSame(1, $this->refresh()->upserted);
        $this->assertSame('Panadol Extra', $this->observation($store, $product)->name);
    }

    public function test_incremental_misses_nothing_when_updated_at_is_stale_only_reconcile_catches_it(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh();
        $stale = '2000-01-01 00:00:00';

        DB::table('products')->where('id', $product->id)->update(['name' => 'Panadol Extra', 'updated_at' => $stale]);

        $this->assertSame(0, $this->refresh()->upserted);
        $this->assertSame('Paracetamol 500mg', $this->observation($store, $product)->name);

        $this->assertSame(1, $this->refresh(true)->upserted);
        $this->assertSame('Panadol Extra', $this->observation($store, $product)->name);
        $this->assertNotNull(CatalogRefreshState::find($store->id)->last_reconciled_at);
    }

    public function test_deleted_product_and_deleted_store_become_tombstones(): void
    {
        $live = $this->store('live');
        $gone = $this->store('gone');
        $deleted = $this->product($live, ['name' => 'Deleted item']);
        $kept = $this->product($live, ['name' => 'Kept item']);
        $inGone = $this->product($gone, ['name' => 'Orphaned item']);
        $this->refresh();

        $deleted->delete();
        $gone->delete();
        $this->refresh();

        $this->assertNotNull($this->observation($live, $deleted)->removed_at);
        $this->assertNull($this->observation($live, $kept)->removed_at);
        $this->assertNotNull($this->observation($gone, $inGone)->removed_at);
        $this->assertSame('Orphaned item', $this->observation($gone, $inGone)->name);
    }

    public function test_hard_deleted_product_is_tombstoned_by_reconcile(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh();

        DB::table('products')->where('id', $product->id)->delete();
        $this->refresh(true);

        $this->assertNotNull($this->observation($store, $product)->removed_at);
    }

    public function test_product_returning_from_soft_delete_clears_removed_at(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh();
        $product->delete();
        $this->refresh();
        $this->assertNotNull($this->observation($store, $product)->removed_at);

        $product->restore();
        $this->refresh();

        $this->assertNull($this->observation($store, $product)->removed_at);
    }

    public function test_rerun_with_no_changes_writes_nothing_and_keeps_observed_at(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh(true);
        $before = $this->observation($store, $product);
        $this->travel(1)->hours();

        $stats = $this->refresh(true);

        $this->assertSame(0, $stats->upserted);
        $this->assertSame(0, $stats->tombstoned);
        $this->assertEquals($before->observed_at, $this->observation($store, $product)->observed_at);
    }

    public function test_watermark_is_per_store_and_advances_only_on_success(): void
    {
        $a = $this->store('a');
        $b = $this->store('b');
        $this->product($a);
        $this->product($b);

        $failing = true;
        DB::listen(function ($query) use ($b, &$failing) {
            if ($failing && str_contains($query->sql, 'insert into "catalog_observations"') && in_array($b->id, $query->bindings, true)) {
                throw new \RuntimeException('simulated failure');
            }
        });

        $stats = $this->refresh();

        $this->assertSame(1, $stats->failedStores);
        $this->assertNotNull(CatalogRefreshState::find($a->id)->watermark_at);
        $this->assertNull(CatalogRefreshState::find($b->id));
        $this->assertSame(1, CatalogObservation::where('store_id', $a->id)->count());

        $failing = false;
        $this->assertSame(0, $this->refresh()->failedStores);
        $this->assertNotNull(CatalogRefreshState::find($b->id)->watermark_at);
        $this->assertSame(1, CatalogObservation::where('store_id', $b->id)->count());
    }

    public function test_future_dated_product_does_not_push_watermark_past_now(): void
    {
        $store = $this->store('a');
        $skewed = $this->product($store, ['name' => 'Skewed clock']);
        DB::table('products')->where('id', $skewed->id)->update(['updated_at' => now()->addDays(3)->toDateTimeString()]);
        $this->refresh();
        $this->assertTrue(CatalogRefreshState::find($store->id)->watermark_at->lte(now()));

        $this->travel(5)->minutes();
        $later = $this->product($store, ['name' => 'Real edit']);
        $this->refresh();

        $this->assertNotNull($this->observation($store, $later));
    }

    public function test_command_refuses_when_flag_off(): void
    {
        config(['catalog.refresh_enabled' => false]);
        $store = $this->store('a');
        $this->product($store);

        $this->artisan('catalog:refresh')
            ->expectsOutputToContain('disabled')
            ->assertFailed();
        $this->artisan('catalog:refresh', ['--reconcile' => true])->assertFailed();

        $this->assertSame(0, CatalogObservation::count());
    }

    public function test_command_runs_when_flag_on(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);

        $this->artisan('catalog:refresh', ['--reconcile' => true])->assertSuccessful();

        $this->assertNotNull($this->observation($store, $product));
    }

    public function test_product_moved_between_stores_keeps_one_observation_per_store(): void
    {
        $a = $this->store('a');
        $b = $this->store('b');
        $product = $this->product($b);
        CatalogObservation::create([
            'store_id' => $a->id, 'store_product_id' => $product->id, 'name' => 'Paracetamol 500mg',
            'fingerprint' => str_repeat('0', 64), 'observed_at' => now(),
        ]);

        $this->refresh(true);

        $this->assertSame(2, CatalogObservation::where('store_product_id', $product->id)->count());
        $this->assertNotNull($this->observation($a, $product)->removed_at);
        $this->assertNull($this->observation($b, $product)->removed_at);
    }

    public function test_selling_price_is_copied(): void
    {
        $store = $this->store('a');
        $product = $this->product($store, ['selling_price' => 150.5]);

        $this->refresh();

        $this->assertSame('150.50', $this->observation($store, $product)->selling_price);
    }

    public function test_observation_without_a_price_is_backfilled_by_reconcile(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh();
        CatalogObservation::query()->update(['selling_price' => null]);

        $this->assertSame(1, $this->refresh(true)->upserted);
        $this->assertSame('150.00', $this->observation($store, $product)->selling_price);
    }

    public function test_price_change_with_stale_updated_at_is_caught_by_reconcile_only(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh();
        $fingerprint = $this->observation($store, $product)->fingerprint;

        DB::table('products')->where('id', $product->id)->update(['selling_price' => 175, 'updated_at' => '2000-01-01 00:00:00']);

        $this->assertSame(0, $this->refresh()->upserted);
        $this->assertSame('150.00', $this->observation($store, $product)->selling_price);

        $this->assertSame(1, $this->refresh(true)->upserted);
        $this->assertSame('175.00', $this->observation($store, $product)->selling_price);
        $this->assertSame($fingerprint, $this->observation($store, $product)->fingerprint);
    }

    public function test_price_change_picked_up_by_the_watermark_updates_the_observation(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh();

        Product::where('id', $product->id)->update(['selling_price' => 200, 'updated_at' => now()->addMinute()]);

        $this->assertSame(1, $this->refresh()->upserted);
        $this->assertSame('200.00', $this->observation($store, $product)->selling_price);
    }

    public function test_price_only_change_does_not_rematch(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->refresh();
        $this->mock(CatalogMatchService::class)->shouldNotReceive('matchObservation');
        DB::table('products')->where('id', $product->id)->update(['selling_price' => 999]);

        $stats = app(CatalogObservationRefresher::class)->refresh(true);

        $this->assertSame([1, []], [$stats->upserted, $stats->changedObservationIds]);
        $this->assertSame('999.00', $this->observation($store, $product)->selling_price);
    }

    public function test_no_cost_or_stock_columns_stored(): void
    {
        $store = $this->store('a');
        $this->product($store);
        $queries = [];
        DB::listen(function ($query) use (&$queries) {
            $queries[] = $query->sql;
        });

        $this->refresh(true);

        $columns = Schema::getColumnListing('catalog_observations');
        foreach (['default_cost_price', 'cost_price', 'supplier_id', 'stock', 'quantity'] as $forbidden) {
            $this->assertNotContains($forbidden, $columns);
        }
        $productReads = array_filter($queries, fn ($sql) => str_contains($sql, 'from "products"'));
        $this->assertNotEmpty($productReads);
        foreach ($productReads as $sql) {
            foreach (['default_cost_price', 'cost', 'stock', 'quantity', 'supplier'] as $forbidden) {
                $this->assertStringNotContainsString($forbidden, $sql);
            }
            $this->assertStringNotContainsString('select *', $sql);
        }
    }

    public function test_refresh_does_not_touch_store_tables(): void
    {
        $store = $this->store('a');
        $product = $this->product($store);
        $this->store('gone')->delete();

        $this->assertStoreTablesUntouched(fn () => $this->refresh());
        $product->delete();

        $this->assertStoreTablesUntouched(fn () => $this->refresh(true));
    }

    public function test_large_store_is_chunked(): void
    {
        $store = $this->store('big');
        $template = (array) DB::table('products')->where('id', $this->product($store)->id)->first();
        $rows = [];
        for ($i = 0; $i < 2499; $i++) {
            $rows[] = array_merge($template, ['id' => (string) Str::uuid(), 'name' => "Item $i"]);
        }
        foreach (array_chunk($rows, 200) as $chunk) {
            DB::table('products')->insert($chunk);
        }
        $productReads = [];
        DB::listen(function ($query) use (&$productReads) {
            if (str_contains($query->sql, 'from "products"') && ! str_contains($query->sql, 'exists')) {
                $productReads[] = $query->sql;
            }
        });

        $this->refresh();

        $this->assertSame(2500, CatalogObservation::where('store_id', $store->id)->count());
        $this->assertGreaterThanOrEqual(3, count($productReads));
        foreach ($productReads as $sql) {
            $this->assertStringContainsString('limit '.CatalogObservationRefresher::CHUNK, $sql);
        }
    }

    public function test_scheduled_refresh_is_off_by_default(): void
    {
        config(['catalog.refresh_enabled' => false]);
        $events = collect(app(Schedule::class)->events())->filter(fn ($e) => str_contains($e->command, 'catalog:refresh'));

        $this->assertCount(2, $events);
        $this->assertSame(0, $events->filter(fn ($e) => $e->filtersPass($this->app))->count());

        config(['catalog.refresh_enabled' => true]);
        $this->assertSame(2, $events->filter(fn ($e) => $e->filtersPass($this->app))->count());
        $this->assertEqualsCanonicalizing(['*/15 * * * *', '30 2 * * *'], $events->pluck('expression')->all());
    }
}
