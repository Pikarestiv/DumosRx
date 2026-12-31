<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogObservation;
use App\Models\NafdacProduct;
use App\Services\Catalog\CatalogQueryService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class CatalogQueryDetailTest extends TestCase
{
    use BuildsCatalogEntries;
    use RefreshDatabase;

    private const FORBIDDEN = ['cost', 'default_cost_price', 'stock', 'quantity', 'supplier'];

    private function detail(string $id): array
    {
        return app(CatalogQueryService::class)->detail($id);
    }

    private function sortedKeys(array $row): array
    {
        $keys = array_keys($row);
        sort($keys);

        return $keys;
    }

    private function keys(array $data): array
    {
        $keys = [];
        $walk = function (array $node) use (&$keys, &$walk) {
            foreach ($node as $key => $value) {
                $keys[] = (string) $key;
                if (is_array($value)) {
                    $walk($value);
                }
            }
        };
        $walk($data);

        return $keys;
    }

    public function test_detail_has_no_cost_stock_or_supplier_keys_and_pins_the_exact_key_sets(): void
    {
        $family = $this->family();
        $variant = $this->variant($family, ['greenbook_product_id' => '9100', 'barcode' => '600123']);
        NafdacProduct::create(['greenbook_product_id' => 9100, 'product_name' => 'Panadol', 'normalized_name' => 'panadol', 'registration_number' => 'A4-9100', 'normalized_nrn' => 'A49100', 'catalog_version' => 1]);
        CatalogMatch::create(['observation_id' => $this->observe('a', ['manufacturer' => 'Emzor'])->id, 'variant_id' => $variant->id, 'confidence' => 'high', 'differences' => ['family' => ['manufacturer']]]);

        CatalogMatch::create(['observation_id' => $this->observe('p')->id, 'variant_id' => null, 'confidence' => 'possible', 'differences' => ['family' => ['strength'], 'candidate_family_ids' => [$family->id], 'candidate_variant_ids' => [$variant->id]]]);

        $detail = $this->detail($family->id);

        $this->assertSame([], array_values(array_intersect($this->keys($detail), self::FORBIDDEN)));
        $this->assertSame(['archive_decision_id', 'fields', 'id', 'merge_decision_id', 'merged_into_id', 'merged_variants', 'possible_matches', 'price', 'status', 'store_count', 'store_differences', 'survivor_id', 'variants'], $this->sortedKeys($detail));
        $this->assertSame(['archive_decision_id', 'barcode', 'fields', 'greenbook_product_id', 'id', 'merge_decision_id', 'nafdac_number', 'pack_size', 'price', 'registration_number', 'status', 'store_count'], $this->sortedKeys($detail['variants'][0]));
        $observationKeys = ['barcode', 'candidate_family_ids', 'candidate_variant_ids', 'confidence', 'derived_form', 'derived_strength', 'differing_fields', 'dosage_form', 'generic_name', 'manufacturer', 'missing_fields', 'nafdac_number', 'name', 'observation_id', 'pack_size', 'selling_price', 'store_id', 'store_name', 'store_product_id', 'strength'];
        $storeRowKeys = [...$observationKeys, 'currency', 'is_demo', 'variant_id'];
        sort($storeRowKeys);
        $this->assertSame($storeRowKeys, $this->sortedKeys($detail['store_differences'][0]));
        $this->assertSame(['barcode', 'candidate_family_ids', 'candidate_variant_ids', 'candidates', 'confidence', 'currency', 'derived_form', 'derived_strength', 'differing_fields', 'dosage_form', 'generic_name', 'manufacturer', 'missing_fields', 'nafdac_number', 'name', 'observation_id', 'pack_size', 'selling_price', 'store_id', 'store_name', 'store_product_id', 'strength'], $this->sortedKeys($detail['possible_matches'][0]));
        $this->assertSame(['family_id', 'family_name', 'pack_size', 'variant_id'], $this->sortedKeys($detail['possible_matches'][0]['candidates'][0]));
        $this->assertSame(['brand', 'generic_name', 'strength', 'dosage_form', 'manufacturer', 'category'], array_keys($detail['fields']));
        $this->assertSame(['source', 'state', 'value', 'values'], $this->sortedKeys($detail['fields']['brand']));
        $this->assertSame(['id', 'brand', 'generic_name', 'strength', 'dosage_form', 'manufacturer', 'category', 'variant_count', 'store_count', 'price', 'status', 'provenance', 'needs_review'], array_keys(app(CatalogQueryService::class)->list([], 1)->items()[0]));
        $this->assertSame('A4-9100', $detail['variants'][0]['registration_number']);
        $this->assertSame(1, $detail['store_count']);
    }

    public function test_detail_shows_unresolved_conflicting_values_with_provenance(): void
    {
        $family = $this->family(['manufacturer' => null]);
        foreach ([['GSK', 'Suggestions'], ['Emzor', 'Suggestions'], ['Fidson', 'Store']] as [$value, $source]) {
            CatalogFieldValue::create(['owner_type' => 'product', 'owner_id' => $family->id, 'field' => 'manufacturer', 'value' => $value, 'source' => $source]);
        }

        $fields = $this->detail($family->id)['fields'];

        $this->assertSame('unresolved', $fields['manufacturer']['state']);
        $this->assertEqualsCanonicalizing([['GSK', 'Suggestions'], ['Emzor', 'Suggestions'], ['Fidson', 'Store']], array_map(fn ($v) => [$v['value'], $v['source']], $fields['manufacturer']['values']));
        $this->assertSame('missing', $fields['dosage_form']['state']);
    }

    public function test_detail_shows_per_store_differences_by_opaque_store_id(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        $same = $this->observe('same');
        $different = $this->observe('different', ['name' => 'Panadol 500', 'manufacturer' => 'Emzor']);
        CatalogMatch::create(['observation_id' => $same->id, 'variant_id' => $variant->id, 'confidence' => 'high', 'differences' => ['family' => [], 'variant' => []]]);
        CatalogMatch::create(['observation_id' => $different->id, 'variant_id' => $variant->id, 'confidence' => 'high', 'differences' => ['family' => ['manufacturer', 'name'], 'variant' => ['split']]]);

        $rows = $this->detail($family->id)['store_differences'];

        $this->assertCount(1, $rows);
        $this->assertSame([$this->storeId('different'), 'Panadol 500', ['manufacturer', 'name']], [$rows[0]['store_id'], $rows[0]['name'], $rows[0]['differing_fields']]);
        $this->assertSame(['strength', 'dosage_form', 'pack_size', 'barcode'], array_values(array_intersect(['strength', 'dosage_form', 'pack_size', 'barcode'], array_keys($rows[0]))));
    }

    public function test_archived_or_merged_family_detail_points_to_survivor(): void
    {
        $survivor = $this->family(['brand' => 'Survivor']);
        $middle = $this->family(['brand' => 'Middle', 'merged_into_id' => $survivor->id]);
        $absorbed = $this->family(['brand' => 'Absorbed', 'merged_into_id' => $middle->id, 'status' => 'archived']);

        $this->assertSame([$survivor->id, $survivor->id, $middle->id], [$this->detail($absorbed->id)['survivor_id'], $this->detail($middle->id)['survivor_id'], $this->detail($absorbed->id)['merged_into_id']]);
        $this->assertSame([$survivor->id, null], [$this->detail($survivor->id)['survivor_id'], $this->detail($survivor->id)['merged_into_id']]);
    }

    public function test_detail_exposes_the_active_archive_and_merge_decision_ids(): void
    {
        $family = $this->family(['brand' => 'Archived', 'status' => 'archived']);
        $variant = $this->variant($family, ['status' => 'archived']);
        $this->decide('override', ['owner_type' => 'family', 'owner_id' => $family->id, 'field' => 'status', 'value' => 'archived'], '2026-01-01 00:00:00');
        $latest = $this->decide('override', ['owner_type' => 'family', 'owner_id' => $family->id, 'field' => 'status', 'value' => 'archived'], '2026-01-02 00:00:00');
        $reverted = $this->decide('override', ['owner_type' => 'family', 'owner_id' => $family->id, 'field' => 'status', 'value' => 'archived'], '2026-01-03 00:00:00');
        $reverted->forceFill(['reverted_at' => now()])->save();
        $variantDecision = $this->decide('override', ['owner_type' => 'variant', 'owner_id' => $variant->id, 'field' => 'status', 'value' => 'archived']);
        $survivor = $this->family(['brand' => 'Survivor']);
        $merged = $this->family(['brand' => 'Merged', 'status' => 'merged', 'merged_into_id' => $survivor->id]);
        $merge = $this->decide('merge', ['kind' => 'families', 'absorbed_id' => $merged->id, 'survivor_id' => $survivor->id]);
        $undone = $this->family(['brand' => 'Undone', 'status' => 'merged', 'merged_into_id' => $survivor->id]);
        $this->decide('merge', ['kind' => 'families', 'absorbed_id' => $undone->id, 'survivor_id' => $survivor->id])->forceFill(['reverted_at' => now()])->save();
        $active = $this->family(['brand' => 'Active']);
        $this->decide('override', ['owner_type' => 'family', 'owner_id' => $active->id, 'field' => 'status', 'value' => 'archived'])->forceFill(['reverted_at' => now()])->save();

        $archived = $this->detail($family->id);
        $this->assertSame([$latest->id, null], [$archived['archive_decision_id'], $archived['merge_decision_id']]);
        $this->assertSame([$variantDecision->id, null], [$archived['variants'][0]['archive_decision_id'], $archived['variants'][0]['merge_decision_id']]);
        $this->assertSame([null, $merge->id], [$this->detail($merged->id)['archive_decision_id'], $this->detail($merged->id)['merge_decision_id']]);
        $this->assertSame(null, $this->detail($undone->id)['merge_decision_id']);
        $this->assertSame([null, null], [$this->detail($active->id)['archive_decision_id'], $this->detail($survivor->id)['merge_decision_id']]);
    }

    public function test_detail_lists_merged_variants_with_their_merge_decision(): void
    {
        $family = $this->family();
        $survivor = $this->variant($family, ['pack_size' => '12']);
        $absorbed = $this->variant($family, ['pack_size' => '24', 'status' => 'merged', 'merged_into_id' => $survivor->id]);
        $other = $this->variant($family, ['pack_size' => '36', 'status' => 'merged', 'merged_into_id' => $survivor->id]);
        $decision = $this->decide('merge', ['kind' => 'variants', 'absorbed_id' => $absorbed->id, 'survivor_id' => $survivor->id]);
        $this->decide('merge', ['kind' => 'variants', 'absorbed_id' => $other->id, 'survivor_id' => $survivor->id])->forceFill(['reverted_at' => now()])->save();

        $detail = $this->detail($family->id);

        $this->assertSame([$survivor->id], array_column($detail['variants'], 'id'));
        $entries = collect($detail['merged_variants'])->keyBy('id');
        $this->assertSame(['id', 'merge_decision_id', 'merged_into_id', 'pack_size'], $this->sortedKeys($detail['merged_variants'][0]));
        $this->assertSame([$survivor->id, $decision->id, '24'], [$entries[$absorbed->id]['merged_into_id'], $entries[$absorbed->id]['merge_decision_id'], $entries[$absorbed->id]['pack_size']]);
        $this->assertNull($entries[$other->id]['merge_decision_id']);
        $this->assertSame([], $this->detail($this->family(['brand' => 'Clean'])->id)['merged_variants']);
    }

    private function spanStores(int $stores, string $variantId, string $prefix, array $differences): void
    {
        foreach (range(1, $stores) as $n) {
            CatalogMatch::create(['observation_id' => $this->observe("{$prefix}{$n}")->id, 'variant_id' => $variantId, 'confidence' => 'high', 'differences' => $differences]);
        }
    }

    private function queryCount(callable $work, array &$sql = []): int
    {
        $count = 0;
        DB::listen(function ($query) use (&$count, &$sql) {
            $count++;
            $sql[] = $query->sql;
        });
        $work();

        return $count;
    }

    public function test_detail_of_a_family_spanning_many_stores_is_bounded(): void
    {
        $small = $this->family(['brand' => 'Small']);
        $this->spanStores(2, $this->variant($small)->id, 'sm', ['family' => ['manufacturer']]);
        $smallQueries = $this->queryCount(fn () => $this->detail($small->id));

        $family = $this->family(['brand' => 'Popular']);
        $first = $this->variant($family, ['pack_size' => '12']);
        $second = $this->variant($family, ['pack_size' => '24']);
        $this->spanStores(100, $first->id, 'a', ['family' => ['manufacturer']]);
        $this->spanStores(30, $first->id, 'noise', ['family' => [], 'variant' => ['split']]);
        $this->spanStores(20, $second->id, 'b', ['family' => ['name']]);
        foreach (range(1, 20) as $n) {
            CatalogMatch::where('observation_id', CatalogObservation::where('store_id', $this->storeId("b{$n}"))->value('id'))->update(['variant_id' => $second->id]);
        }

        $detail = null;
        $sql = [];
        $queries = $this->queryCount(function () use (&$detail, $family) {
            $detail = $this->detail($family->id);
        }, $sql);

        $this->assertCount(50, $detail['store_differences']);
        $this->assertSame(150, $detail['store_count']);
        $this->assertSame([150 - 20, 20], array_column($detail['variants'], 'store_count'));
        $this->assertLessThanOrEqual($smallQueries + 6, $queries);
        foreach (array_filter($sql, fn ($q) => str_contains($q, 'differences')) as $query) {
            $this->assertStringContainsString('limit', $query);
        }
    }
}
