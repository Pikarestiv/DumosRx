<?php

namespace Tests\Feature\Catalog;

use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogProduct;
use App\Models\NafdacProduct;
use App\Services\Catalog\CatalogFieldResolver;
use App\Services\Catalog\CatalogImportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\BuildsCatalogEntries;
use Tests\TestCase;

class CatalogFieldResolverTest extends TestCase
{
    use BuildsCatalogEntries;
    use RefreshDatabase;

    private function resolver(): CatalogFieldResolver
    {
        return app(CatalogFieldResolver::class);
    }

    private function value(CatalogProduct $family, string $field, string $value, string $source, ?string $ref = null): void
    {
        CatalogFieldValue::create(['owner_type' => 'product', 'owner_id' => $family->id, 'field' => $field, 'value' => $value, 'source' => $source, 'source_ref' => $ref]);
    }

    private function nafdac(array $overrides = []): NafdacProduct
    {
        return NafdacProduct::create($overrides + [
            'greenbook_product_id' => 7001, 'product_name' => 'Panadol', 'normalized_name' => 'panadol',
            'registration_number' => 'A4-1000', 'normalized_nrn' => 'A41000', 'strength' => '500mg',
            'dosage_form' => 'Tablet', 'pack_size' => '10x10', 'active_ingredients' => 'Paracetamol',
            'manufacturer_name' => 'Beecham', 'category' => 'Analgesics', 'catalog_version' => 1,
        ]);
    }

    public function test_precedence_is_you_then_nafdac_then_suggestions_then_store(): void
    {
        $family = $this->family();
        $steps = [['StoreCo', 'Store'], ['SuggestCo', 'Suggestions'], ['NafCo', 'NAFDAC'], ['MyCo', 'You']];

        foreach ($steps as [$value, $source]) {
            $this->value($family, 'manufacturer', $value, $source);

            $resolved = $this->resolver()->resolve($family)['manufacturer'];

            $this->assertSame(['resolved', $value, $source], [$resolved['state'], $resolved['value'], $resolved['source']]);
        }
        $this->assertCount(4, $resolved['values']);
    }

    public function test_conflicting_store_manufacturers_stay_unresolved_with_provenance(): void
    {
        $first = $this->observe('a', ['manufacturer' => 'GSK']);
        $this->matcher()->matchObservation($first);
        $this->matcher()->matchObservation($this->observe('b', ['manufacturer' => 'Emzor']));
        $this->matcher()->matchObservation($this->observe('c', ['manufacturer' => 'gsk ']));
        $this->matcher()->matchObservation($this->observe('d', ['manufacturer' => 'Fidson', 'removed_at' => now()]));

        $manufacturer = $this->resolver()->resolve(CatalogProduct::sole())['manufacturer'];

        $this->assertSame(['unresolved', null, null], [$manufacturer['state'], $manufacturer['value'], $manufacturer['source']]);
        $stores = collect($manufacturer['values'])->mapWithKeys(fn ($v) => [mb_strtolower(trim($v['value'])) => [$v['source'], $v['stores']]])->all();
        $this->assertSame(['gsk' => ['Store', 2], 'emzor' => ['Store', 1]], $stores);
        $this->assertSame('resolved', $this->resolver()->resolve(CatalogProduct::sole())['strength']['state']);
    }

    public function test_single_store_rename_resolves_to_the_new_value(): void
    {
        $observation = $this->observe('a', ['manufacturer' => 'GSK']);
        $this->matcher()->matchObservation($observation);
        $observation->update(['manufacturer' => 'Haleon']);
        $this->matcher()->rebuild();

        $manufacturer = $this->resolver()->resolve(CatalogProduct::sole())['manufacturer'];

        $this->assertSame(['resolved', 'Haleon', 'Store'], [$manufacturer['state'], $manufacturer['value'], $manufacturer['source']]);
        $this->assertSame(['Haleon'], array_column($manufacturer['values'], 'value'));
    }

    public function test_store_field_values_are_the_fallback_when_no_observation_is_live(): void
    {
        $observation = $this->observe('a', ['manufacturer' => 'GSK']);
        $this->matcher()->matchObservation($observation);
        $observation->update(['removed_at' => now()]);

        $manufacturer = $this->resolver()->resolve(CatalogProduct::sole())['manufacturer'];

        $this->assertSame(['resolved', 'GSK', 'Store'], [$manufacturer['state'], $manufacturer['value'], $manufacturer['source']]);
    }

    public function test_category_ignores_store_and_suggestions_and_falls_back_to_uncategorised(): void
    {
        $family = $this->family();
        $variant = $this->variant($family);
        $this->value($family, 'category', 'General', 'Store');
        $this->value($family, 'category', 'Pain relief', 'Suggestions');

        $this->assertSame(['resolved', 'Uncategorised', null], array_slice(array_values($this->resolver()->resolve($family)['category']), 0, 3));

        $this->nafdac();
        $variant->update(['greenbook_product_id' => '7001']);
        $category = $this->resolver()->resolve($family)['category'];

        $this->assertSame(['resolved', 'Analgesics', 'NAFDAC'], [$category['state'], $category['value'], $category['source']]);
        $this->assertSame(['Analgesics'], array_column($category['values'], 'value'));
    }

    public function test_nafdac_values_resolve_through_greenbook_product_id_without_copying(): void
    {
        $nafdac = $this->nafdac();
        $family = $this->family(['strength' => null]);
        $variant = $this->variant($family, ['pack_size' => null, 'greenbook_product_id' => '7001']);
        $before = CatalogFieldValue::count();

        $variantFields = $this->resolver()->resolve($variant);
        $familyFields = $this->resolver()->resolve($family);

        $this->assertSame(['10x10', 'NAFDAC', '7001'], [$variantFields['pack_size']['value'], $variantFields['pack_size']['source'], $variantFields['pack_size']['values'][0]['source_ref']]);
        $this->assertSame(['A4-1000', 'NAFDAC'], [$variantFields['nafdac_number']['value'], $variantFields['nafdac_number']['source']]);
        $this->assertSame(['500mg', 'Beecham'], [$familyFields['strength']['value'], $familyFields['manufacturer']['value']]);
        $this->assertSame($before, CatalogFieldValue::count());

        $nafdac->update(['manufacturer_name' => 'Haleon']);

        $this->assertSame('Haleon', $this->resolver()->resolve($family)['manufacturer']['value']);
    }

    public function test_you_override_beats_nafdac_and_import_never_overwrites_it(): void
    {
        $this->nafdac(['product_name' => 'Panadol', 'strength' => '500mg', 'dosage_form' => 'Tablet']);
        app(CatalogImportService::class)->importNafdac();
        $family = CatalogProduct::sole();
        $this->value($family, 'manufacturer', 'Mine', 'You');

        app(CatalogImportService::class)->importNafdac();
        $manufacturer = $this->resolver()->resolve($family)['manufacturer'];

        $this->assertSame(['resolved', 'Mine', 'You'], [$manufacturer['state'], $manufacturer['value'], $manufacturer['source']]);
        $this->assertContains('Beecham', array_column($manufacturer['values'], 'value'));
        $this->assertSame(1, CatalogFieldValue::where(['field' => 'manufacturer', 'source' => 'You'])->count());
    }
}
