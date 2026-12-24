<?php

namespace App\Services\Catalog;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class CatalogPriceStats
{
    /**
     * @param  list<string>  $familyIds
     * @return array<string, list<array<string, mixed>>>
     */
    public function forFamilies(array $familyIds): array
    {
        return $this->grouped('v.catalog_product_id', $familyIds, 'v.catalog_product_id');
    }

    /**
     * @param  list<string>  $variantIds
     * @return array<string, list<array<string, mixed>>>
     */
    public function forVariants(array $variantIds): array
    {
        return $this->grouped('m.variant_id', $variantIds, 'm.variant_id');
    }

    /**
     * @param  list<string>  $variantIds
     * @return list<array<string, mixed>>
     */
    public function forVariantSet(array $variantIds): array
    {
        if ($variantIds === []) {
            return [];
        }

        return $this->summaries($this->base()->whereIn('m.variant_id', $variantIds)->groupBy('s.currency')->selectRaw($this->aggregates()))
            ->map(fn (array $row) => array_diff_key($row, ['owner_id' => 1]))->values()->all();
    }

    /** @return array<string, list<array<string, mixed>>> */
    private function grouped(string $column, array $ids, string $key): array
    {
        if ($ids === []) {
            return [];
        }

        return $this->summaries($this->base()->whereIn($column, $ids)->groupBy($key, 's.currency')->selectRaw("{$key} as owner_id, ".$this->aggregates()))
            ->groupBy('owner_id')->map(fn ($rows) => $rows->map(fn (array $row) => array_diff_key($row, ['owner_id' => 1]))->values()->all())->all();
    }

    private function aggregates(): string
    {
        return 's.currency, min(o.selling_price) as low, avg(o.selling_price) as mean, max(o.selling_price) as high, count(distinct o.store_id) as stores';
    }

    private function base(): Builder
    {
        return DB::table('catalog_matches as m')
            ->join('catalog_variants as v', 'v.id', '=', 'm.variant_id')
            ->join('catalog_observations as o', 'o.id', '=', 'm.observation_id')
            ->join('stores as s', 's.id', '=', 'o.store_id')
            ->whereNull('o.removed_at')->whereNotNull('o.selling_price')->where('s.is_demo', false)
            ->orderBy('s.currency');
    }

    private function summaries(Builder $query)
    {
        return $query->get()->map(fn ($row) => [
            'owner_id' => $row->owner_id ?? null,
            'currency' => $row->currency,
            'min' => self::money($row->low),
            'avg' => self::money($row->mean),
            'max' => self::money($row->high),
            'stores' => (int) $row->stores,
        ]);
    }

    public static function money(mixed $value): ?string
    {
        return $value === null ? null : number_format((float) $value, 2, '.', '');
    }
}
