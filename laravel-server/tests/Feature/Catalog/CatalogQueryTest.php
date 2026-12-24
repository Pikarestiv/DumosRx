<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogProduct;
use App\Models\NafdacProduct;
use App\Services\Catalog\CatalogMissingCounts;
use App\Services\Catalog\CatalogQueryService;
use App\Services\Catalog\NafdacCatalogImportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\Concerns\MakesCatalogDecisions;
use Tests\TestCase;

class CatalogQueryTest extends TestCase
{
    use BuildsCatalogEntries;
    use MakesCatalogDecisions;
    use RefreshDatabase;

    private function query(): CatalogQueryService
    {
        return app(CatalogQueryService::class);
    }

    private function brands(array $filters = []): array
    {
        return array_column($this->query()->list($filters, 1)->items(), 'brand');
    }

    private function complete(string $brand, array $fields = []): CatalogProduct
    {
        $family = $this->family(['brand' => $brand, 'manufacturer' => 'GSK', 'category' => 'Analgesics'] + $fields);
        $this->variant($family, ['barcode' => '600'.random_int(1000000, 9999999), 'nafdac_number' => 'A4-'.random_int(1000, 9999)]);

        return $family;
    }

    private function nafdac(int $id, array $overrides = []): NafdacProduct
    {
        return NafdacProduct::create($overrides + [
            'greenbook_product_id' => $id, 'product_name' => 'Panadol', 'normalized_name' => 'panadol',
            'registration_number' => 'A4-'.$id, 'normalized_nrn' => 'A4'.$id, 'catalog_version' => 1,
        ]);
    }

    public function test_list_paginates_at_50_deterministically(): void
    {
        foreach (range(1, 120) as $n) {
            $this->family(['brand' => sprintf('Brand %03d', $n)]);
        }

        $first = $this->query()->list([], 1);
        $third = $this->query()->list([], 3);

        $this->assertSame([120, 50, 20], [$first->total(), count($first->items()), count($third->items())]);
        $this->assertSame(sprintf('Brand %03d', 1), $first->items()[0]['brand']);
        $this->assertSame(sprintf('Brand %03d', 101), $third->items()[0]['brand']);
        $this->assertSame($first->items(), $this->query()->list([], 1)->items());
    }

    public function test_list_row_carries_resolved_fields_counts_and_provenance(): void
    {
        $family = $this->family(['brand' => 'Panadol', 'manufacturer' => 'GSK']);
        $variant = $this->variant($family, ['greenbook_product_id' => '9001']);
        $this->nafdac(9001, ['category' => 'Analgesics']);
        CatalogFieldValue::create(['owner_type' => 'product', 'owner_id' => $family->id, 'field' => 'manufacturer', 'value' => 'GSK', 'source' => 'You']);
        foreach (['a', 'b', 'a'] as $store) {
            CatalogMatch::create(['observation_id' => $this->observe($store)->id, 'variant_id' => $variant->id, 'confidence' => 'high']);
        }

        $row = $this->query()->list([], 1)->items()[0];

        $this->assertSame(['Panadol', 'Analgesics', 1, 2, 'active'], [$row['brand'], $row['category'], $row['variant_count'], $row['store_count'], $row['status']]);
        $this->assertSame(['You', 'NAFDAC', null], [$row['provenance']['manufacturer'], $row['provenance']['category'], $row['provenance']['brand']]);
        $this->assertFalse($row['needs_review']);
    }

    public function test_uncategorised_fallback_and_needs_review_for_conflicting_values(): void
    {
        $family = $this->family(['brand' => 'Panadol']);
        foreach (['GSK', 'Emzor'] as $value) {
            CatalogFieldValue::create(['owner_type' => 'product', 'owner_id' => $family->id, 'field' => 'manufacturer', 'value' => $value, 'source' => 'Suggestions']);
        }

        $row = $this->query()->list([], 1)->items()[0];

        $this->assertSame(['Uncategorised', true], [$row['category'], $row['needs_review']]);
    }

    public function test_search_by_name_barcode_nafdac_and_escapes_wildcards(): void
    {
        $panadol = $this->family(['brand' => 'Panadol Extra']);
        $this->variant($panadol, ['barcode' => '6001234567890', 'nafdac_number' => 'A4-1000']);
        $this->family(['brand' => 'Amoxil', 'strength' => '250mg']);
        $this->family(['brand' => '100% Pure', 'generic_name' => 'under_score']);

        $this->assertSame(['Panadol Extra'], $this->brands(['search' => 'panadol']));
        $this->assertSame(['Panadol Extra'], $this->brands(['search' => '6001234567890']));
        $this->assertSame(['Panadol Extra'], $this->brands(['search' => 'A4-10']));
        $this->assertSame(['Amoxil'], $this->brands(['search' => '250 MG']));
        $this->assertSame(['100% Pure'], $this->brands(['search' => '%']));
        $this->assertSame(['100% Pure'], $this->brands(['search' => 'under_score']));
        $this->assertSame([], $this->brands(['search' => 'under_scor_']));
        $this->assertSame([], $this->brands(['search' => "x' or 1=1 --"]));
    }

    public function test_missing_filters_each_kind(): void
    {
        $this->complete('Complete');
        $this->family(['brand' => 'NoCategory', 'category' => null, 'manufacturer' => 'GSK']);
        $this->variant($this->family(['brand' => 'NoBarcode', 'manufacturer' => 'GSK', 'category' => 'X']), ['nafdac_number' => 'A4-1']);
        $this->family(['brand' => 'NoDetails', 'category' => 'X', 'manufacturer' => null]);
        $nafdacBacked = $this->family(['brand' => 'ViaNafdac', 'manufacturer' => 'GSK', 'category' => null]);
        $this->variant($nafdacBacked, ['barcode' => '6001', 'greenbook_product_id' => '9002']);
        $this->nafdac(9002, ['category' => 'Antibiotics']);

        $this->assertSame(['NoCategory'], $this->brands(['missing' => 'category']));
        $this->assertSame(['NoBarcode', 'NoCategory', 'NoDetails'], $this->brands(['missing' => 'barcode']));
        $this->assertSame(['NoCategory', 'NoDetails'], $this->brands(['missing' => 'nafdac']));
        $this->assertSame(['NoDetails'], $this->brands(['missing' => 'details']));
    }

    public function test_status_and_source_filters(): void
    {
        $active = $this->family(['brand' => 'Active']);
        $archived = $this->family(['brand' => 'Archived', 'status' => 'archived']);
        $this->family(['brand' => 'Merged', 'merged_into_id' => $active->id]);
        CatalogFieldValue::create(['owner_type' => 'product', 'owner_id' => $active->id, 'field' => 'brand', 'value' => 'Active', 'source' => 'Suggestions']);
        $this->variant($archived, ['greenbook_product_id' => '9003']);
        CatalogMatch::create(['observation_id' => $this->observe('a')->id, 'variant_id' => $this->variant($active, ['pack_size' => '99'])->id, 'confidence' => 'high']);

        $this->assertSame(['Active'], $this->brands());
        $this->assertSame(['Archived'], $this->brands(['status' => 'archived']));
        $this->assertSame(['Active', 'Archived'], $this->brands(['status' => 'all']));
        $this->assertNotContains('Merged', $this->brands(['status' => 'all']));
        $this->assertSame(['Active'], $this->brands(['source' => 'Suggestions']));
        $this->assertSame(['Active'], $this->brands(['source' => 'Store']));
        $this->assertSame([], $this->brands(['source' => 'You']));
        $this->assertSame([], $this->brands(['source' => 'NAFDAC']));
        $this->assertSame(['Archived'], $this->brands(['source' => 'NAFDAC', 'status' => 'archived']));
    }

    private function queriesDuring(callable $work): array
    {
        $queries = [];
        DB::listen(function ($query) use (&$queries) {
            $queries[] = $query->sql;
        });
        $work();

        return $queries;
    }

    public function test_list_query_count_is_constant_per_page(): void
    {
        $this->seedFamilies(1, 'One');
        $one = $this->queriesDuring(fn () => $this->query()->list(['search' => 'one'], 1));

        $this->seedFamilies(50, 'Many');
        $many = $this->queriesDuring(fn () => $this->query()->list(['search' => 'many'], 1));

        $this->assertCount(50, $this->query()->list(['search' => 'many'], 1)->items());
        $this->assertCount(count($one), $many);
    }

    private function seedFamilies(int $count, string $prefix): void
    {
        foreach (range(1, $count) as $n) {
            $family = $this->family(['brand' => "{$prefix} {$n}"]);
            $variant = $this->variant($family);
            CatalogFieldValue::create(['owner_type' => 'product', 'owner_id' => $family->id, 'field' => 'manufacturer', 'value' => 'GSK', 'source' => 'Suggestions']);
            CatalogMatch::create(['observation_id' => $this->observe("s{$prefix}{$n}")->id, 'variant_id' => $variant->id, 'confidence' => 'high']);
        }
    }

    public function test_missing_counts_cached_and_refreshed_after_changes(): void
    {
        $family = $this->family(['brand' => 'A', 'category' => null]);
        $this->assertSame(['category' => 1, 'barcode' => 1, 'nafdac' => 1, 'details' => 1], $this->query()->missingCounts());
        $this->assertTrue(Cache::has(CatalogMissingCounts::CACHE_KEY));

        $this->family(['brand' => 'B', 'category' => null]);
        $this->assertSame(1, $this->query()->missingCounts()['category']);

        $this->decisions()->archive('family', $family->id, $this->admin());
        $this->assertSame(1, $this->query()->missingCounts()['category']);
        $this->assertSame(1, CatalogProduct::where('status', 'archived')->count());

        $this->family(['brand' => 'C', 'category' => null]);
        $this->matcher()->rebuild();
        $this->assertSame(2, $this->query()->missingCounts()['category']);

        $this->decisions()->override('family', CatalogProduct::where('brand', 'B')->value('id'), 'category', 'Analgesics', $this->admin());
        $this->assertSame(1, $this->query()->missingCounts()['category']);

        Cache::forget(CatalogMissingCounts::CACHE_KEY);
        $this->assertSame(1, $this->query()->missingCounts()['category']);
    }

    public function test_possible_matches_lists_conflicts_and_unmatched_with_counts(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        $possible = $this->observe('p', ['name' => 'Panadol Possible']);
        $conflict = $this->observe('c', ['name' => 'Panadol Conflict']);
        $unmatched = $this->observe('u', ['name' => 'Panadol Blocked']);
        $ignored = $this->observe('i');
        $removed = $this->observe('r', ['removed_at' => now()]);
        $matched = $this->observe('m');
        CatalogMatch::create(['observation_id' => $possible->id, 'variant_id' => null, 'confidence' => 'possible', 'differences' => ['family' => ['strength'], 'candidate_family_ids' => [$family->id], 'candidate_variant_ids' => [$variant->id]]]);
        CatalogMatch::create(['observation_id' => $conflict->id, 'variant_id' => null, 'confidence' => 'conflict', 'differences' => ['family' => ['barcode'], 'candidate_family_ids' => [$family->id], 'candidate_variant_ids' => [$variant->id]]]);
        CatalogMatch::create(['observation_id' => $unmatched->id, 'variant_id' => null, 'confidence' => 'none', 'differences' => ['decision' => 'different', 'candidate_family_ids' => [$family->id], 'candidate_variant_ids' => [$variant->id]]]);
        CatalogMatch::create(['observation_id' => $ignored->id, 'variant_id' => null, 'confidence' => 'none', 'differences' => ['decision' => 'ignore']]);
        CatalogMatch::create(['observation_id' => $removed->id, 'variant_id' => null, 'confidence' => 'possible', 'differences' => ['candidate_family_ids' => [$family->id]]]);
        CatalogMatch::create(['observation_id' => $matched->id, 'variant_id' => $variant->id, 'confidence' => 'high']);

        $page = $this->query()->possibleMatches(1);

        $this->assertSame(['Panadol Conflict', 'Panadol Possible', 'Panadol Blocked'], array_column($page->items(), 'name'));
        $this->assertSame(['conflict', 'possible', 'none'], array_column($page->items(), 'confidence'));
        $this->assertSame(['barcode'], $page->items()[0]['differing_fields']);
        $this->assertSame([[$family->id], [$variant->id], $this->storeId('c')], [$page->items()[0]['candidate_family_ids'], $page->items()[0]['candidate_variant_ids'], $page->items()[0]['store_id']]);
        $this->assertSame(['possible' => 1, 'conflict' => 1, 'unmatched' => 1], $this->query()->possibleMatchCounts());
        $this->assertSame(['Panadol Conflict', 'Panadol Possible'], array_column($this->query()->detail($family->id)['possible_matches'], 'name'));
    }

    public function test_possible_matches_carry_candidate_labels_with_a_constant_query_count(): void
    {
        $family = $this->family(['brand' => 'Panadol']);
        $variant = $this->variant($family, ['pack_size' => '24']);
        $this->seedPossible(1, $family, $variant);
        $one = $this->queriesDuring(fn () => $this->query()->possibleMatches(1));

        foreach (range(1, 8) as $n) {
            $other = $this->family(['brand' => "Other {$n}", 'strength' => "{$n}mg"]);
            $this->seedPossible(10 + $n, $other, $this->variant($other, ['pack_size' => "{$n}0"]));
        }
        $many = $this->queriesDuring(fn () => $this->query()->possibleMatches(1));

        $this->assertCount(count($one), $many);
        $first = collect($this->query()->possibleMatches(1)->items())->firstWhere('name', 'Candidate 1');
        $this->assertSame([['variant_id' => $variant->id, 'family_id' => $family->id, 'family_name' => 'Panadol', 'pack_size' => '24']], $first['candidates']);
    }

    public function test_merged_variants_are_never_offered_as_candidates(): void
    {
        $family = $this->family(['brand' => 'Panadol']);
        $live = $this->variant($family, ['pack_size' => '12']);
        $merged = $this->variant($family, ['pack_size' => '24', 'status' => 'merged', 'merged_into_id' => $live->id]);
        CatalogMatch::create(['observation_id' => $this->observe('m1', ['name' => 'Candidate M'])->id, 'variant_id' => null, 'confidence' => 'possible', 'differences' => ['family' => ['strength'], 'candidate_family_ids' => [$family->id], 'candidate_variant_ids' => [$live->id, $merged->id]]]);

        $row = $this->query()->possibleMatches(1)->items()[0];

        $this->assertSame([$live->id], array_column($row['candidates'], 'variant_id'));
    }

    private function seedPossible(int $n, $family, $variant): void
    {
        CatalogMatch::create(['observation_id' => $this->observe("c{$n}", ['name' => "Candidate {$n}"])->id, 'variant_id' => null, 'confidence' => 'possible', 'differences' => ['family' => ['strength'], 'candidate_family_ids' => [$family->id], 'candidate_variant_ids' => [$variant->id]]]);
    }

    public function test_query_service_reads_only_the_allowed_store_columns_and_never_other_store_tables(): void
    {
        $family = $this->complete('Panadol');
        CatalogMatch::create(['observation_id' => $this->observe('a')->id, 'variant_id' => $family->variants()->value('id'), 'confidence' => 'high', 'differences' => ['family' => ['manufacturer']]]);

        $queries = $this->queriesDuring(function () use ($family) {
            Cache::forget(CatalogMissingCounts::CACHE_KEY);
            $this->query()->list(['search' => 'pana', 'source' => 'Store', 'missing' => 'category'], 1);
            $this->query()->missingCounts();
            $this->query()->detail($family->id);
            $this->query()->possibleMatches(1);
            $this->query()->possibleMatchCounts();
        });

        $this->assertNotEmpty($queries);
        foreach ($queries as $sql) {
            $this->assertDoesNotMatchRegularExpression('/["`\s.](products|stock_batches|categories|batches|suppliers|sales|sale_items)["`\s.]/i', $sql, $sql);
            if (preg_match('/["`\s.]stores["`\s.]/i', $sql)) {
                $this->assertDoesNotMatchRegularExpression('/(?<![\w"`])["`]?s["`]?\.\*/', $sql, $sql);
                preg_match_all('/(?<![\w"`])["`]?s["`]?\.["`]?(\w+)/', $sql, $columns);
                $this->assertSame([], array_values(array_diff($columns[1], ['id', 'name', 'currency', 'is_demo'])), $sql);
            }
        }
    }

    public function test_nafdac_catalog_import_refreshes_missing_counts(): void
    {
        $this->variant($this->family(['brand' => 'Panadol', 'category' => null]), ['greenbook_product_id' => '9500']);
        $this->assertSame(1, $this->query()->missingCounts()['category']);

        app(NafdacCatalogImportService::class)->importRecords([
            ['productId' => 9500, 'productName' => 'Panadol', 'registrationNumber' => 'A4-9500', 'category' => 'Drugs', 'status' => 'Active'],
        ]);

        $this->assertSame(0, $this->query()->missingCounts()['category']);
    }
}
