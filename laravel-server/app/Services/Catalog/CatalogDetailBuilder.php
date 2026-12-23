<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class CatalogDetailBuilder
{
    private const STORE_ROW_LIMIT = 50;

    private const CHUNK = 100;

    public function __construct(
        private readonly CatalogFieldResolver $resolver,
        private readonly CatalogPossibleMatches $matches,
    ) {}

    /** @return array<string, mixed> */
    public function build(string $familyId): array
    {
        $family = CatalogProduct::findOrFail($familyId);
        $variants = $family->variants()->whereNull('merged_into_id')->orderBy('id')->get();
        $variantIds = $variants->pluck('id')->all();
        $perVariant = $this->base($variantIds)->groupBy('m.variant_id')->selectRaw('m.variant_id, count(distinct o.store_id) as total')->pluck('total', 'variant_id');

        return [
            'id' => $family->id,
            'status' => $family->status,
            'merged_into_id' => $family->merged_into_id,
            'survivor_id' => CatalogSurvivor::family($family->id)?->id,
            'fields' => $this->resolver->resolve($family),
            'store_count' => (int) $this->base($variantIds)->distinct()->count('o.store_id'),
            'variants' => $variants->map(fn (CatalogVariant $variant) => $this->variant($variant, (int) ($perVariant[$variant->id] ?? 0)))->all(),
            'store_differences' => $this->storeDifferences($variantIds),
            'possible_matches' => $this->matches->forFamily($family->id),
        ];
    }

    private function variant(CatalogVariant $variant, int $storeCount): array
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
            'store_count' => $storeCount,
            'fields' => $fields,
        ];
    }

    private function base(array $variantIds): Builder
    {
        return DB::table('catalog_matches as m')->join('catalog_observations as o', 'o.id', '=', 'm.observation_id')
            ->whereIn('m.variant_id', $variantIds)->whereNull('o.removed_at');
    }

    /** @return list<array<string, mixed>> */
    private function storeDifferences(array $variantIds): array
    {
        $rows = [];
        $after = '';
        while (count($rows) < self::STORE_ROW_LIMIT) {
            $chunk = $this->base($variantIds)->where('o.id', '>', $after)->orderBy('o.id')->limit(self::CHUNK)
                ->get(['m.variant_id', 'm.confidence', 'm.differences', 'm.observation_id', 'o.id as oid', 'o.store_id', 'o.store_product_id', 'o.name', 'o.generic_name',
                    'o.strength', 'o.dosage_form', 'o.pack_size', 'o.barcode', 'o.nafdac_number', 'o.manufacturer']);
            foreach ($chunk as $row) {
                $mapped = CatalogPossibleMatches::row($row) + ['variant_id' => $row->variant_id];
                if ($mapped['differing_fields'] !== [] && count($rows) < self::STORE_ROW_LIMIT) {
                    $rows[] = $mapped;
                }
            }
            if ($chunk->count() < self::CHUNK) {
                break;
            }
            $after = $chunk->last()->oid;
        }

        return $rows;
    }
}
