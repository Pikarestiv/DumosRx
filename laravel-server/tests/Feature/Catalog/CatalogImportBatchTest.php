<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogImport;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use App\Models\NafdacProduct;
use App\Services\Catalog\BatchResult;
use App\Services\Catalog\CatalogImportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CatalogImportBatchTest extends TestCase
{
    use RefreshDatabase;

    private string $seedPath;

    protected function setUp(): void
    {
        parent::setUp();
        $this->freezeTime();
        $this->seedPath = tempnam(sys_get_temp_dir(), 'seed');
        file_put_contents($this->seedPath, json_encode(['header' => [], 'products' => [
            ['name' => 'Zed', 'generic_name' => 'Zedine', 'strength' => '10mg', 'dosage_form' => 'Tablet', 'manufacturer' => null],
            ['name' => 'Zed', 'generic_name' => 'Zedine', 'strength' => '20mg', 'dosage_form' => 'Tablet', 'manufacturer' => 'Zco'],
            ['name' => 'Zed', 'generic_name' => 'Zedine', 'strength' => '5000mg', 'dosage_form' => 'Tablet', 'manufacturer' => null],
            ['name' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet', 'manufacturer' => 'GSK'],
            ['name' => 'Panadol', 'generic_name' => 'Paracetamol', 'strength' => '500mg', 'dosage_form' => 'Tablet', 'manufacturer' => 'GSK'],
            ['name' => ' ', 'generic_name' => null, 'strength' => null, 'dosage_form' => null, 'manufacturer' => null],
            ['name' => 'Ibu', 'generic_name' => null, 'strength' => null, 'dosage_form' => null, 'manufacturer' => null],
        ]]));
    }

    protected function tearDown(): void
    {
        @unlink($this->seedPath);
        parent::tearDown();
    }

    private function service(): CatalogImportService
    {
        return app(CatalogImportService::class);
    }

    private function nafdac(int $id, string $strength, string $pack): void
    {
        NafdacProduct::create([
            'greenbook_product_id' => $id, 'product_name' => 'Amoxil', 'normalized_name' => 'amoxil',
            'registration_number' => "A4-{$id}", 'normalized_nrn' => "A4{$id}", 'strength' => $strength,
            'dosage_form' => 'Capsule', 'pack_size' => $pack, 'active_ingredients' => 'Amoxicillin',
            'manufacturer_name' => 'Beecham', 'catalog_version' => 1,
        ]);
    }

    private function snapshot(): array
    {
        return [
            'families' => CatalogProduct::orderBy('identity_key')->get(['identity_key', 'brand', 'manufacturer', 'origin'])->toArray(),
            'variants' => CatalogVariant::orderBy('identity_key')->get(['identity_key', 'pack_size', 'nafdac_number', 'greenbook_product_id'])->toArray(),
            'values' => CatalogFieldValue::orderBy('field')->orderBy('value')->orderBy('source_ref')->get(['owner_type', 'field', 'value', 'source', 'source_ref'])->toArray(),
        ];
    }

    private function wipe(): void
    {
        CatalogFieldValue::query()->delete();
        CatalogProduct::query()->delete();
        CatalogImport::query()->delete();
    }

    /** @return list<BatchResult> */
    private function drain(callable $batch): array
    {
        $results = [];
        $import = null;
        $cursor = null;
        do {
            $results[] = $result = $batch($import, $cursor);
            $cursor = $result->nextCursor;
            $import = CatalogImport::find($cursor['import_id']);
        } while (! $result->done && count($results) < 50);

        return $results;
    }

    public function test_suggestions_in_one_row_batches_match_the_full_import_under_one_undoable_import(): void
    {
        $this->service()->importSuggestions($this->seedPath);
        $expected = $this->snapshot();
        $this->wipe();

        $results = $this->drain(fn ($import, $cursor) => $this->service()->importSuggestionsBatch($import, $cursor, 0, $this->seedPath, 1));

        $this->assertCount(7, $results);
        $this->assertSame([1, 2, 3, 4, 5, 6, 7], array_map(fn (BatchResult $r) => $r->processed, $results));
        $this->assertSame([7], array_unique(array_map(fn (BatchResult $r) => $r->total, $results)));
        $this->assertSame($expected, $this->snapshot());
        $this->assertSame(['5000mg'], CatalogFieldValue::where('field', 'strength')->whereNotNull('source_ref')->pluck('value')->all());
        $import = CatalogImport::sole();
        $this->assertSame('completed', $import->status);
        $this->assertSame($import->rows()->count(), array_sum(array_map(fn (BatchResult $r) => $r->summary['records'], $results)));

        $this->service()->undo($import);

        $this->assertSame(0, CatalogProduct::count());
        $this->assertSame(0, CatalogFieldValue::count());
    }

    public function test_the_import_stays_running_until_the_final_batch(): void
    {
        $first = $this->service()->importSuggestionsBatch(null, null, 0, $this->seedPath, 3);

        $this->assertFalse($first->done);
        $this->assertSame(['import_id' => CatalogImport::sole()->id, 'offset' => 3], $first->nextCursor);
        $this->assertSame('running', CatalogImport::sole()->status);
    }

    public function test_repeating_a_batch_changes_nothing(): void
    {
        $first = $this->service()->importSuggestionsBatch(null, null, 0, $this->seedPath, 4);
        $import = CatalogImport::sole();
        $after = $this->snapshot();
        $rows = $import->rows()->count();

        $again = $this->service()->importSuggestionsBatch($import, null, 0, $this->seedPath, 4);

        $this->assertSame($first->nextCursor, $again->nextCursor);
        $this->assertSame(0, $again->summary['records']);
        $this->assertSame($after, $this->snapshot());
        $this->assertSame($rows, $import->rows()->count());
    }

    public function test_nafdac_in_one_row_batches_matches_the_full_import(): void
    {
        $this->nafdac(30, '250mg', '10x10');
        $this->nafdac(10, '250mg', '20x10');
        $this->nafdac(20, '5000mg', '1x10');
        $this->service()->importNafdac();
        $expected = $this->snapshot();
        $this->wipe();

        $results = $this->drain(fn ($import, $cursor) => $this->service()->importNafdacBatch($import, $cursor, 0, 1));

        $this->assertSame([10, 20, 30, 30], array_map(fn (BatchResult $r) => $r->nextCursor['after'], $results));
        $this->assertSame([1, 2, 3, 3], array_map(fn (BatchResult $r) => $r->processed, $results));
        $this->assertTrue(end($results)->done);
        $this->assertSame($expected, $this->snapshot());
        $this->assertSame('completed', CatalogImport::sole()->status);
    }

    public function test_the_time_spent_replaying_earlier_rows_counts_against_the_budget(): void
    {
        foreach ([10, 20, 30, 40] as $id) {
            $this->nafdac($id, '250mg', '10x10');
        }
        $first = $this->service()->importNafdacBatch(null, null, 0, 1);
        \Illuminate\Support\Facades\DB::listen(function ($query) {
            if (str_contains($query->sql, '"greenbook_product_id" <= ?') && str_contains($query->sql, 'limit')) {
                $this->travel(10)->seconds();
            }
        });

        $second = $this->service()->importNafdacBatch(CatalogImport::sole(), $first->nextCursor, 5, 1);

        $this->assertSame(20, $second->nextCursor['after']);
    }

    public function test_an_empty_nafdac_table_finishes_in_one_batch(): void
    {
        $result = $this->service()->importNafdacBatch(null, null, 0);

        $this->assertTrue($result->done);
        $this->assertSame(0, $result->processed);
        $this->assertSame(0, $result->total);
        $this->assertSame('completed', CatalogImport::sole()->status);
    }
}
