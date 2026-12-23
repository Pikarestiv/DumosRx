<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogMatch;
use App\Models\NafdacProduct;
use App\Services\Catalog\CatalogQueryService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class CatalogQueryDetailTest extends TestCase
{
    use BuildsCatalogEntries;
    use RefreshDatabase;

    private const FORBIDDEN = ['price', 'selling_price', 'cost', 'default_cost_price', 'stock', 'quantity', 'supplier', 'store_name', 'store_names'];

    private function detail(string $id): array
    {
        return app(CatalogQueryService::class)->detail($id);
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

    public function test_detail_has_no_price_cost_stock_or_store_name_keys(): void
    {
        $family = $this->family();
        $variant = $this->variant($family, ['greenbook_product_id' => '9100', 'barcode' => '600123']);
        NafdacProduct::create(['greenbook_product_id' => 9100, 'product_name' => 'Panadol', 'normalized_name' => 'panadol', 'registration_number' => 'A4-9100', 'normalized_nrn' => 'A49100', 'catalog_version' => 1]);
        CatalogMatch::create(['observation_id' => $this->observe('a', ['manufacturer' => 'Emzor'])->id, 'variant_id' => $variant->id, 'confidence' => 'high', 'differences' => ['family' => ['manufacturer']]]);

        $detail = $this->detail($family->id);

        $this->assertSame([], array_values(array_intersect($this->keys($detail), self::FORBIDDEN)));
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
}
