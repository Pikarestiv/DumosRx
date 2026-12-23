<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use App\Models\NafdacProduct;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class CatalogFieldResolver
{
    public const UNCATEGORISED = 'Uncategorised';

    private const PRECEDENCE = ['You', 'NAFDAC', 'Suggestions', 'Store'];

    private const CATEGORY_SOURCES = ['You', 'NAFDAC'];

    private const FAMILY_FIELDS = ['brand', 'generic_name', 'strength', 'dosage_form', 'manufacturer', 'category'];

    private const VARIANT_FIELDS = ['pack_size', 'barcode', 'nafdac_number'];

    private const NAFDAC_COLUMNS = [
        'strength' => 'strength', 'dosage_form' => 'dosage_form', 'pack_size' => 'pack_size',
        'manufacturer' => 'manufacturer_name', 'category' => 'category', 'nafdac_number' => 'registration_number',
    ];

    private const OBSERVATION_COLUMNS = [
        'brand' => 'name', 'generic_name' => 'generic_name', 'strength' => 'strength', 'dosage_form' => 'dosage_form',
        'manufacturer' => 'manufacturer', 'pack_size' => 'pack_size', 'barcode' => 'barcode', 'nafdac_number' => 'nafdac_number',
    ];

    /**
     * @return array<string, array{state: string, value: ?string, source: ?string, values: list<array{value: string, source: string, source_ref: ?string, stores: int}>}>
     */
    public function resolve(CatalogProduct|CatalogVariant $owner): array
    {
        $isFamily = $owner instanceof CatalogProduct;
        $fields = $isFamily ? self::FAMILY_FIELDS : self::VARIANT_FIELDS;
        $variants = $isFamily
            ? $owner->variants()->whereNull('merged_into_id')->get(['id', 'greenbook_product_id'])
            : collect([$owner]);

        $observed = $this->observed($variants->pluck('id')->all());
        $stored = $this->stored($isFamily ? 'product' : 'variant', $owner->id)
            ->when($observed->isNotEmpty(), fn (Collection $c) => $c->where('source', '!=', 'Store'));
        $candidates = $stored->merge($this->nafdac($variants))->merge($observed)->whereIn('field', $fields);

        $resolved = [];
        foreach ($fields as $field) {
            $resolved[$field] = $this->field($field, $candidates->where('field', $field));
        }

        return $resolved;
    }

    private function field(string $field, Collection $candidates): array
    {
        $sources = $field === 'category' ? self::CATEGORY_SOURCES : self::PRECEDENCE;
        $values = $candidates->whereIn('source', $sources)
            ->groupBy(fn (array $c) => $c['source'].'|'.mb_strtolower(trim($c['value'])))
            ->map(fn (Collection $group) => [
                'value' => $group->first()['value'],
                'source' => $group->first()['source'],
                'source_ref' => $group->pluck('source_ref')->filter()->first(),
                'stores' => $group->pluck('store_id')->filter()->unique()->count(),
            ])
            ->sortBy(fn (array $v) => array_search($v['source'], self::PRECEDENCE, true))
            ->values();

        if ($values->isEmpty()) {
            return $field === 'category'
                ? ['state' => 'resolved', 'value' => self::UNCATEGORISED, 'source' => null, 'values' => []]
                : ['state' => 'missing', 'value' => null, 'source' => null, 'values' => []];
        }

        $top = $values->where('source', $values->first()['source']);
        $single = $top->count() === 1;

        return [
            'state' => $single ? 'resolved' : 'unresolved',
            'value' => $single ? $top->first()['value'] : null,
            'source' => $single ? $top->first()['source'] : null,
            'values' => $values->all(),
        ];
    }

    private function stored(string $ownerType, string $ownerId): Collection
    {
        return CatalogFieldValue::where(['owner_type' => $ownerType, 'owner_id' => $ownerId])->get()->toBase()
            ->map(fn (CatalogFieldValue $v) => $this->candidate($v->field, $v->value, $v->source, $v->source_ref))
            ->filter();
    }

    private function nafdac(Collection $variants): Collection
    {
        $ids = $variants->pluck('greenbook_product_id')->filter()->unique()->all();

        return NafdacProduct::whereIn('greenbook_product_id', $ids)->get()->toBase()->flatMap(
            fn (NafdacProduct $row) => collect(self::NAFDAC_COLUMNS)->map(
                fn (string $column, string $field) => $this->candidate($field, $row->{$column}, 'NAFDAC', (string) $row->greenbook_product_id)
            )->filter()->values()
        );
    }

    /** @param list<string> $variantIds */
    private function observed(array $variantIds): Collection
    {
        if ($variantIds === []) {
            return collect();
        }

        return DB::table('catalog_matches')
            ->join('catalog_observations', 'catalog_observations.id', '=', 'catalog_matches.observation_id')
            ->whereIn('catalog_matches.variant_id', $variantIds)
            ->whereNull('catalog_observations.removed_at')
            ->get(['catalog_observations.store_id', ...array_map(fn ($c) => 'catalog_observations.'.$c, array_unique(self::OBSERVATION_COLUMNS))])
            ->flatMap(fn ($row) => collect(self::OBSERVATION_COLUMNS)->map(
                fn (string $column, string $field) => $this->candidate($field, $row->{$column}, 'Store', CatalogEntryBuilder::PROVENANCE, $row->store_id)
            )->filter()->values());
    }

    private function candidate(string $field, ?string $value, string $source, ?string $ref, ?string $storeId = null): ?array
    {
        if (trim((string) $value) === '') {
            return null;
        }

        return ['field' => $field, 'value' => $value, 'source' => $source, 'source_ref' => $ref, 'store_id' => $storeId];
    }
}
