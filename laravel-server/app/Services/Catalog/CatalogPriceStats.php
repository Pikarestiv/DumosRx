<?php

namespace App\Services\Catalog;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class CatalogPriceStats
{
    public const CURRENCY = "coalesce(nullif(s.currency, ''), 'NGN')";

    public const CURRENCY_OF_ROW = "case when s.id is null then null else coalesce(nullif(s.currency, ''), 'NGN') end";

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

        return $this->summaries($this->base()->whereIn('m.variant_id', $variantIds)->groupBy(DB::raw(self::CURRENCY))->selectRaw($this->aggregates()))
            ->map(fn (array $row) => array_diff_key($row, ['owner_id' => 1]))->values()->all();
    }

    /** @return array<string, list<array<string, mixed>>> */
    private function grouped(string $column, array $ids, string $key): array
    {
        if ($ids === []) {
            return [];
        }

        return $this->summaries($this->base()->whereIn($column, $ids)->groupBy($key, DB::raw(self::CURRENCY))->selectRaw("{$key} as owner_id, ".$this->aggregates()))
            ->groupBy('owner_id')->map(fn ($rows) => $rows->map(fn (array $row) => array_diff_key($row, ['owner_id' => 1]))->values()->all())->all();
    }

    private function aggregates(): string
    {
        return self::CURRENCY.' as currency, min(CAST(ROUND(o.selling_price * 100) AS SIGNED)) as low, sum(CAST(ROUND(o.selling_price * 100) AS SIGNED)) as total, count(*) as observations, max(CAST(ROUND(o.selling_price * 100) AS SIGNED)) as high, count(distinct o.store_id) as stores';
    }

    private function base(): Builder
    {
        return DB::table('catalog_matches as m')
            ->join('catalog_variants as v', 'v.id', '=', 'm.variant_id')
            ->join('catalog_observations as o', 'o.id', '=', 'm.observation_id')
            ->join('stores as s', 's.id', '=', 'o.store_id')
            ->whereNull('o.removed_at')->where('o.selling_price', '>', 0)->where('s.is_demo', false)->whereNull('s.deleted_at')
            ->orderByRaw(self::CURRENCY);
    }

    private function summaries(Builder $query)
    {
        return $query->get()->map(fn ($row) => [
            'owner_id' => $row->owner_id ?? null,
            'currency' => $row->currency,
            'min' => self::fromCents((int) $row->low),
            'avg' => self::fromCents(intdiv(2 * (int) $row->total + (int) $row->observations, 2 * (int) $row->observations)),
            'max' => self::fromCents((int) $row->high),
            'stores' => (int) $row->stores,
        ]);
    }

    private static function fromCents(int $cents): string
    {
        return intdiv($cents, 100).'.'.str_pad((string) ($cents % 100), 2, '0', STR_PAD_LEFT);
    }

    public static function money(mixed $value): ?string
    {
        return $value === null ? null : number_format((float) $value, 2, '.', '');
    }
}
