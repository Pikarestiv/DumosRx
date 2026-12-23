<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Support\Facades\DB;

class CatalogDetailBuilder
{
    private const STORE_ROW_LIMIT = 50;

    public function __construct(
        private readonly CatalogFieldResolver $resolver,
        private readonly CatalogPossibleMatches $matches,
    ) {}

    /** @return array<string, mixed> */
    public function build(string $familyId): array
    {
        $family = CatalogProduct::findOrFail($familyId);
        $variants = $family->variants()->whereNull('merged_into_id')->orderBy('id')->get();
        $observations = $this->observations($variants->pluck('id')->all());

        return [
            'id' => $family->id,
            'status' => $family->status,
            'merged_into_id' => $family->merged_into_id,
            'survivor_id' => CatalogSurvivor::family($family->id)?->id,
            'fields' => $this->resolver->resolve($family),
            'store_count' => $observations->pluck('store_id')->unique()->count(),
            'variants' => $variants->map(fn (CatalogVariant $variant) => $this->variant($variant, $observations))->all(),
            'store_differences' => $observations->filter(fn (array $row) => $row['differing_fields'] !== [])->take(self::STORE_ROW_LIMIT)->values()->all(),
            'possible_matches' => $this->matches->forFamily($family->id),
        ];
    }

    private function variant(CatalogVariant $variant, $observations): array
    {
        $fields = $this->resolver->resolve($variant);

        return [
            'id' => $variant->id,
            'pack_size' => $variant->pack_size,
            'barcode' => $variant->barcode,
            'nafdac_number' => $variant->nafdac_number,
            'greenbook_product_id' => $variant->greenbook_product_id,
            'registration_number' => $fields['nafdac_number']['value'],
            'status' => $variant->status,
            'store_count' => $observations->where('variant_id', $variant->id)->pluck('store_id')->unique()->count(),
            'fields' => $fields,
        ];
    }

    private function observations(array $variantIds)
    {
        return DB::table('catalog_matches as m')->join('catalog_observations as o', 'o.id', '=', 'm.observation_id')
            ->whereIn('m.variant_id', $variantIds)->whereNull('o.removed_at')
            ->orderBy('o.store_id')->orderBy('o.id')
            ->get(['m.variant_id', 'm.confidence', 'm.differences', 'm.observation_id', 'o.store_id', 'o.store_product_id', 'o.name', 'o.generic_name',
                'o.strength', 'o.dosage_form', 'o.pack_size', 'o.barcode', 'o.nafdac_number', 'o.manufacturer'])
            ->map(fn ($row) => CatalogPossibleMatches::row($row) + ['variant_id' => $row->variant_id]);
    }
}
