<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class CatalogDetailBuilder
{
    private const STORE_ROW_LIMIT = 50;

    private const CHUNK = 100;

    private const MERGED_VARIANT_LIMIT = 50;

    public function __construct(
        private readonly CatalogFieldResolver $resolver,
        private readonly CatalogPossibleMatches $matches,
        private readonly CatalogPriceStats $prices,
    ) {}

    /** @return array<string, mixed> */
    public function build(string $familyId): array
    {
        $family = CatalogProduct::findOrFail($familyId);
        $variants = $family->variants()->whereNull('merged_into_id')->orderBy('id')->get();
        $variantIds = $variants->pluck('id')->all();
        $merged = $family->variants()->whereNotNull('merged_into_id')->orderBy('id')->limit(self::MERGED_VARIANT_LIMIT)->get(['id', 'pack_size', 'merged_into_id']);
        $decisions = $this->decisionIds([$family->id, ...$variantIds, ...$merged->pluck('id')->all()]);
        $variantPrices = $this->prices->forVariants($variantIds);
        $perVariant = $this->base($variantIds)->groupBy('m.variant_id')->selectRaw('m.variant_id, count(distinct o.store_id) as total')->pluck('total', 'variant_id');

        return [
            'id' => $family->id,
            'status' => $family->status,
            'merged_into_id' => $family->merged_into_id,
            'survivor_id' => CatalogSurvivor::family($family->id)?->id,
            'archive_decision_id' => $this->archived($family->status, $decisions['archive'][$family->id] ?? null),
            'merge_decision_id' => $decisions['merge'][$family->id] ?? null,
            'fields' => $this->resolver->resolve($family),
            'store_count' => (int) $this->base($variantIds)->distinct()->count('o.store_id'),
            'price' => $this->prices->forVariantSet($variantIds),
            'variants' => $variants->map(fn (CatalogVariant $variant) => $this->variant($variant, (int) ($perVariant[$variant->id] ?? 0), $decisions, $variantPrices[$variant->id] ?? []))->all(),
            'merged_variants' => $merged->map(fn (CatalogVariant $variant) => [
                'id' => $variant->id,
                'pack_size' => $variant->pack_size,
                'merged_into_id' => $variant->merged_into_id,
                'merge_decision_id' => $decisions['merge'][$variant->id] ?? null,
            ])->all(),
            'store_differences' => $this->storeDifferences($variantIds),
            'possible_matches' => $this->matches->forFamily($family->id),
        ];
    }

    private function variant(CatalogVariant $variant, int $storeCount, array $decisions, array $price): array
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
            'archive_decision_id' => $this->archived($variant->status, $decisions['archive'][$variant->id] ?? null),
            'merge_decision_id' => $decisions['merge'][$variant->id] ?? null,
            'store_count' => $storeCount,
            'price' => $price,
            'fields' => $fields,
        ];
    }

    private function archived(string $status, ?string $decisionId): ?string
    {
        return $status === 'archived' ? $decisionId : null;
    }

    /**
     * @param  list<string>  $ids
     * @return array{archive: array<string, string>, merge: array<string, string>}
     */
    private function decisionIds(array $ids): array
    {
        $archive = CatalogDecision::whereNull('reverted_at')->where('type', 'override')->where('target->field', 'status')
            ->whereIn('target->owner_id', $ids)->orderBy('created_at')->orderBy('id')->get(['id', 'target'])
            ->mapWithKeys(fn (CatalogDecision $d) => [$d->target['owner_id'] => $d->id])->all();
        $merge = CatalogDecision::whereNull('reverted_at')->where('type', 'merge')
            ->whereIn('target->absorbed_id', $ids)->orderBy('created_at')->orderBy('id')->get(['id', 'target'])
            ->mapWithKeys(fn (CatalogDecision $d) => [$d->target['absorbed_id'] => $d->id])->all();

        return ['archive' => $archive, 'merge' => $merge];
    }

    private function base(array $variantIds): Builder
    {
        return DB::table('catalog_matches as m')->join('catalog_observations as o', 'o.id', '=', 'm.observation_id')
            ->leftJoin('stores as s', 's.id', '=', 'o.store_id')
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
                    'o.strength', 'o.dosage_form', 'o.pack_size', 'o.barcode', 'o.nafdac_number', 'o.manufacturer', 'o.selling_price', DB::raw(CatalogPriceStats::CURRENCY_OF_ROW.' as currency'), 's.name as store_name', 's.is_demo']);
            foreach ($chunk as $row) {
                $mapped = CatalogPossibleMatches::row($row) + ['variant_id' => $row->variant_id, 'is_demo' => (bool) $row->is_demo];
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
