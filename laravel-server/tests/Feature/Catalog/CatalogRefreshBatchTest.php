<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogRefreshState;
use App\Models\Product;
use App\Models\Store;
use App\Models\User;
use App\Services\Catalog\BatchResult;
use App\Services\Catalog\CatalogObservationRefresher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\AssertsStoreTablesUntouched;
use Tests\TestCase;

class CatalogRefreshBatchTest extends TestCase
{
    use AssertsStoreTablesUntouched;
    use RefreshDatabase;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->freezeTime();
        $this->owner = User::create(['first_name' => 'Owner', 'last_name' => 'A', 'email' => 'owner@dumosrx.com', 'password' => bcrypt('password'), 'role' => 'store_owner']);
    }

    private function store(string $slug): Store
    {
        return Store::create(['user_id' => $this->owner->id, 'name' => $slug, 'store_slug' => $slug, 'device_id' => 'WEB-'.$slug]);
    }

    private function product(Store $store, string $name, string $pack = '12'): Product
    {
        return Product::create(['user_id' => $this->owner->id, 'store_id' => $store->id, 'name' => $name, 'strength' => '500mg', 'pack_size' => $pack, 'selling_price' => 150, 'default_cost_price' => 90]);
    }

    private function refresher(): CatalogObservationRefresher
    {
        return app(CatalogObservationRefresher::class);
    }

    /** @return list<BatchResult> */
    private function drain(bool $reconcile, ?array $cursor = null): array
    {
        $results = [];
        do {
            $results[] = $result = $this->refresher()->refreshBatch($reconcile, $cursor, 0, 1);
            $cursor = $result->nextCursor;
        } while (! $result->done && count($results) < 50);

        return $results;
    }

    private function snapshot(): array
    {
        return [
            'observations' => CatalogObservation::orderBy('store_product_id')->get(['store_id', 'store_product_id', 'name', 'pack_size', 'fingerprint', 'removed_at', 'observed_at'])->toArray(),
            'state' => CatalogRefreshState::orderBy('store_id')->get()->toArray(),
            'matches' => CatalogMatch::count(),
        ];
    }

    private function wipe(): void
    {
        CatalogObservation::query()->delete();
        CatalogRefreshState::query()->delete();
        CatalogProduct::query()->delete();
    }

    /** @return array{Store, Store, Store} */
    private function world(): array
    {
        $a = $this->store('a');
        $b = $this->store('b');
        $gone = $this->store('gone');
        foreach (['Panadol 500mg', 'Amoxil 500mg', 'Calpol 500mg'] as $name) {
            $this->product($a, $name);
        }
        $this->product($b, 'Panadol 500mg', '24');
        $this->product($gone, 'Gone 500mg');

        return [$a, $b, $gone];
    }

    public function test_one_product_batches_reach_the_same_observations_as_a_full_refresh(): void
    {
        [$a, , $gone] = $this->world();
        $this->refresher()->refresh();
        $gone->delete();
        Product::where('store_id', $a->id)->where('name', 'Amoxil 500mg')->first()->delete();
        DB::table('products')->where('store_id', $a->id)->where('name', 'Calpol 500mg')->delete();
        $this->travel(1)->minutes();
        DB::beginTransaction();
        $this->refresher()->refresh(true);
        $expected = $this->snapshot();
        DB::rollBack();

        $results = $this->drain(true);

        $this->assertGreaterThan(4, count($results));
        $this->assertSame([3, 3], [end($results)->total, end($results)->processed]);
        $this->assertSame($expected, $this->snapshot());
        $this->assertSame(['stores' => 3, 'upserted' => 1, 'tombstoned' => 2, 'failed_stores' => 0], $this->sum($results));
    }

    /** @param list<BatchResult> $results */
    private function sum(array $results): array
    {
        $sum = [];
        foreach ($results as $result) {
            foreach ($result->summary as $key => $count) {
                $sum[$key] = ($sum[$key] ?? 0) + $count;
            }
        }

        return $sum;
    }

    public function test_a_store_watermark_advances_only_when_that_store_completes_across_batches(): void
    {
        [$a, $b] = $this->world();

        $first = $this->refresher()->refreshBatch(false, null, 0, 1);

        $this->assertFalse($first->done);
        $this->assertSame(1, CatalogObservation::where('store_id', $this->firstStoreId())->count());
        $this->assertSame(0, CatalogRefreshState::count());

        $results = [$first, ...$this->drain(false, $first->nextCursor)];

        $this->assertNotNull(CatalogRefreshState::find($a->id)->watermark_at);
        $this->assertNotNull(CatalogRefreshState::find($b->id)->watermark_at);
        $this->assertSame(5, CatalogObservation::count());
        $this->assertTrue(end($results)->done);
    }

    private function firstStoreId(): string
    {
        return Store::orderBy('id')->value('id');
    }

    public function test_an_edit_made_while_a_store_spans_batches_is_caught_by_the_next_incremental_refresh(): void
    {
        $store = $this->store('a');
        [$early, $late] = [$this->product($store, 'Aaa 500mg'), $this->product($store, 'Bbb 500mg')];
        [$early, $late] = strcmp($early->id, $late->id) < 0 ? [$early, $late] : [$late, $early];

        $first = $this->refresher()->refreshBatch(false, null, 0, 1);
        $this->travel(1)->minutes();
        $early->update(['name' => 'Early edited']);
        $this->travel(1)->minutes();
        $late->update(['name' => 'Late edited']);
        $this->drain(false, $first->nextCursor);
        $this->refresher()->refresh();

        $this->assertSame('Early edited', CatalogObservation::where('store_product_id', $early->id)->value('name'));
        $this->assertSame('Late edited', CatalogObservation::where('store_product_id', $late->id)->value('name'));
    }

    public function test_a_failing_store_is_counted_keeps_its_watermark_and_the_next_store_still_runs(): void
    {
        [$a, $b] = $this->world();
        $failing = $this->firstStoreId() === $a->id ? $a : $b;
        DB::listen(function ($query) use ($failing) {
            if (str_contains($query->sql, 'insert into "catalog_observations"') && in_array($failing->id, $query->bindings, true)) {
                throw new \RuntimeException('simulated failure');
            }
        });

        $results = $this->drain(false);

        $this->assertSame(1, $this->sum($results)['failed_stores']);
        $this->assertNull(CatalogRefreshState::find($failing->id));
        $other = $failing->is($a) ? $b : $a;
        $this->assertNotNull(CatalogRefreshState::find($other->id)->watermark_at);
        $this->assertTrue(end($results)->done);
    }

    public function test_repeating_a_batch_writes_nothing_new(): void
    {
        $this->world();
        $first = $this->refresher()->refreshBatch(false, null, 0, 1);
        $before = $this->snapshot();

        $again = $this->refresher()->refreshBatch(false, null, 0, 1);

        $this->assertSame($first->nextCursor, $again->nextCursor);
        $this->assertSame(0, $again->summary['upserted']);
        $this->assertSame($before, $this->snapshot());
    }

    public function test_batches_never_write_store_tables(): void
    {
        [, , $gone] = $this->world();
        $gone->delete();

        $this->assertStoreTablesUntouched(fn () => $this->drain(false));
        $this->assertStoreTablesUntouched(fn () => $this->drain(true));
    }
}
