<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\Catalog\CatalogProduct;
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

    /** @return array{orphan: CatalogObservation, ignored: CatalogObservation, ibuA: CatalogObservation, ibuB: CatalogObservation} */
    private function world(): array
    {
        $this->variant($this->family(['brand' => 'Amoxil', 'generic_name' => 'Amoxicillin', 'strength' => '250mg', 'dosage_form' => 'Capsule']), ['barcode' => '6150123456780']);
        $this->observe('a', ['name' => 'Panadol Extra 500mg Tablets']);
        $ibuA = $this->observe('a', ['name' => 'Ibuprofen', 'generic_name' => null, 'strength' => null, 'dosage_form' => null, 'pack_size' => null]);
        $ibuB = $this->observe('b', ['name' => 'Ibuprofen', 'generic_name' => null, 'strength' => null, 'dosage_form' => null, 'pack_size' => null]);
        $this->observe('a', ['name' => 'Zinnat 250mg Tablets', 'generic_name' => 'Cefuroxime', 'strength' => '250mg']);
        $this->observe('b', ['name' => 'ZINNAT 250MG TAB', 'generic_name' => 'Cefuroxime', 'strength' => '250mg', 'pack_size' => '24']);
        $orphan = $this->observe('c', ['name' => 'Gone 5mg Tablets', 'generic_name' => 'Gone', 'strength' => '5mg']);
        $ignored = $this->observe('d', ['name' => 'Panadol 500mg Tablets']);
        $this->matchAll();
        $this->matcher()->rebuild();
        $this->decide('ignore', ['observation' => $this->key($ignored)]);
        $this->decide('different', ['a' => ['observation' => $this->key($ibuA)], 'b' => ['observation' => $this->key($ibuB)]]);
        CatalogObservation::whereKey($orphan->id)->update(['removed_at' => now()]);

        return ['orphan' => $orphan, 'ignored' => $ignored, 'ibuA' => $ibuA, 'ibuB' => $ibuB];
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
        $w = $this->world();
        $this->assertSame($this->variantOf($w['ibuA']), $this->variantOf($w['ibuB']));
        $this->assertNotSame('none', CatalogMatch::find($w['ignored']->id)->confidence);
        DB::beginTransaction();
        CatalogMatch::query()->delete();
        $this->matcher()->rebuild();
        $expected = $this->canonical();
        DB::rollBack();

        $results = $this->drain();

        $this->assertGreaterThan(6, count($results));
        $this->assertTrue(end($results)->done);
        $this->assertSame([6, 6], [end($results)->total, end($results)->processed]);
        $this->assertSame($expected, $this->canonical());
        $this->assertNotSame($this->variantOf($w['ibuA']), $this->variantOf($w['ibuB']));
        $this->assertSame('none', CatalogMatch::find($w['ignored']->id)->confidence);
        $this->assertNull(CatalogMatch::find($w['orphan']->id));
    }

    public function test_a_one_shot_rebuild_equals_clearing_matches_first(): void
    {
        $this->world();
        DB::beginTransaction();
        CatalogMatch::query()->delete();
        $this->matcher()->rebuild();
        $expected = $this->canonical();
        DB::rollBack();

        $this->matcher()->rebuild();

        $this->assertSame($expected, $this->canonical());
    }

    private function canonical(): array
    {
        $families = CatalogProduct::pluck('identity_key', 'id');
        $variants = CatalogVariant::pluck('identity_key', 'id');

        return [
            'families' => CatalogProduct::orderBy('identity_key')->get(['identity_key', 'status', 'origin'])->toArray(),
            'variants' => CatalogVariant::orderBy('identity_key')->get()->map(fn (CatalogVariant $v) => [$v->identity_key, $families[$v->catalog_product_id], $v->status, $v->origin])->all(),
            'matches' => CatalogMatch::orderBy('observation_id')->get()->map(fn (CatalogMatch $m) => [
                $m->observation_id, $m->variant_id === null ? null : $variants[$m->variant_id], $m->confidence,
                $this->canonicalIds($m->differences, $families->all() + $variants->all()),
            ])->all(),
        ];
    }

    private function canonicalIds(mixed $value, array $ids): mixed
    {
        if (is_array($value)) {
            return array_map(fn ($v) => $this->canonicalIds($v, $ids), $value);
        }

        return is_string($value) && isset($ids[$value]) ? $ids[$value] : $value;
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
        $this->assertNull(CatalogMatch::find($w['orphan']->id));
        $this->assertSame('none', CatalogMatch::find($w['ignored']->id)->confidence);
    }

    public function test_a_decision_reverted_between_batches_does_not_skip_the_next_decision_key(): void
    {
        $w = $this->world();
        $cursor = null;
        $batches = 0;
        do {
            $cursor = $this->matcher()->rebuildBatch($cursor, 0, 1)->nextCursor;
        } while (($cursor['phase'] !== 'decisions' || $this->decisionKeysDone($cursor) < 1) && ++$batches < 50);
        $this->assertLessThan(50, $batches, 'The decisions phase never recorded a processed decision.');
        CatalogDecision::where('type', 'ignore')->update(['reverted_at' => now()]);
        CatalogMatch::whereKey($w['ibuA']->id)->delete();

        $this->drain($cursor);

        $this->assertNotNull(CatalogMatch::find($w['ibuA']->id));
    }

    private function decisionKeysDone(array $cursor): int
    {
        return CatalogDecision::where('id', '<=', $cursor['after_decision'] ?? '')->count();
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
