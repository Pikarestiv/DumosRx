<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogVariant;
use App\Services\Catalog\BatchResult;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\AssertsStoreTablesUntouched;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class CatalogRebuildBatchTest extends TestCase
{
    use AssertsStoreTablesUntouched;
    use BuildsCatalogEntries;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->freezeTime();
    }

    /** @return array{orphan: CatalogObservation, ignored: CatalogObservation} */
    private function world(): array
    {
        $this->variant($this->family(['brand' => 'Amoxil', 'generic_name' => 'Amoxicillin', 'strength' => '250mg', 'dosage_form' => 'Capsule']), ['barcode' => '6150123456780']);
        $this->observe('a', ['name' => 'Panadol Extra 500mg Tablets']);
        $this->observe('a', ['name' => 'Ibuprofen', 'generic_name' => null, 'strength' => null, 'dosage_form' => null, 'pack_size' => null]);
        $this->observe('b', ['name' => 'Ibuprofen', 'generic_name' => null, 'strength' => null, 'dosage_form' => null, 'pack_size' => null]);
        $this->observe('a', ['name' => 'Zinnat 250mg Tablets', 'generic_name' => 'Cefuroxime', 'strength' => '250mg']);
        $this->observe('b', ['name' => 'ZINNAT 250MG TAB', 'generic_name' => 'Cefuroxime', 'strength' => '250mg', 'pack_size' => '24']);
        $orphan = $this->observe('c', ['name' => 'Gone 5mg Tablets', 'generic_name' => 'Gone', 'strength' => '5mg']);
        $ignored = $this->observe('d', ['name' => 'Panadol 500mg Tablets']);
        $this->matchAll();
        $this->matcher()->rebuild();
        $this->decide('ignore', ['observation' => $this->key($ignored)]);
        CatalogObservation::whereKey($orphan->id)->update(['removed_at' => now()]);

        return ['orphan' => $orphan, 'ignored' => $ignored];
    }

    /** @return list<BatchResult> */
    private function drain(?array $cursor = null): array
    {
        $results = [];
        do {
            $results[] = $result = $this->matcher()->rebuildBatch($cursor, 0, 1);
            $cursor = $result->nextCursor;
        } while (! $result->done && count($results) < 50);

        return $results;
    }

    public function test_one_observation_batches_rebuild_the_same_matches_as_a_full_rebuild(): void
    {
        $this->world();
        DB::beginTransaction();
        $this->matcher()->rebuild();
        $expected = $this->snapshot();
        DB::rollBack();

        $results = $this->drain();

        $this->assertGreaterThan(6, count($results));
        $this->assertTrue(end($results)->done);
        $this->assertSame([6, 6], [end($results)->total, end($results)->processed]);
        $this->assertSame($expected, $this->snapshot());
    }

    public function test_the_first_batch_clears_matches_and_orphans_are_archived_only_on_the_final_batch(): void
    {
        $w = $this->world();
        $orphanVariant = $this->variantOf($w['orphan']);

        $first = $this->matcher()->rebuildBatch(null, 0, 1);

        $this->assertFalse($first->done);
        $this->assertSame(1, CatalogMatch::count());
        $this->assertSame('active', CatalogVariant::find($orphanVariant)->status);

        $this->drain($first->nextCursor);

        $this->assertSame('archived', CatalogVariant::find($orphanVariant)->status);
        $this->assertSame('none', CatalogMatch::find($w['ignored']->id)->confidence);
    }

    public function test_repeating_a_batch_leaves_the_same_end_state(): void
    {
        $this->world();
        $first = $this->matcher()->rebuildBatch(null, 0, 1);
        $second = $this->matcher()->rebuildBatch($first->nextCursor, 0, 1);
        $this->drain($second->nextCursor);
        $expected = $this->snapshot();

        $this->matcher()->rebuildBatch($first->nextCursor, 0, 1);
        $this->drain($second->nextCursor);

        $this->assertSame($expected, $this->snapshot());
    }

    public function test_batches_never_write_store_tables(): void
    {
        $this->world();

        $this->assertStoreTablesUntouched(fn () => $this->drain());
    }
}
