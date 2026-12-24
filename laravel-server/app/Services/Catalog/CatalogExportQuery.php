<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

class CatalogExportQuery
{
    public const IDENTITY = ['family_id', 'variant_id', 'brand', 'generic_name', 'strength', 'dosage_form', 'manufacturer', 'category', 'pack_size', 'barcode', 'nafdac_number', 'status', 'store_count'];

    public const PRICES = ['currency', 'price_min', 'price_avg', 'price_max', 'priced_stores'];

    public const NUMERIC = ['store_count', 'price_min', 'price_avg', 'price_max', 'priced_stores'];

    private const NAME_LIMIT = 20;

    public function __construct(
        private readonly CatalogListQuery $list,
        private readonly CatalogPriceStats $prices,
    ) {}

    /** @return list<string> */
    public static function columns(bool $withPrices, bool $withNames): array
    {
        return [...self::IDENTITY, ...($withPrices ? self::PRICES : []), ...($withNames ? ['stores'] : [])];
    }

    public function count(array $filters): int
    {
        return $this->variants($filters)->count();
    }

    /** @return array{rows: list<array<string, mixed>>, next_after: ?string} */
    public function page(array $filters, ?string $after, int $limit, bool $withPrices, bool $withNames): array
    {
        $variants = $this->variants($filters)->when($after !== null, fn (Builder $q) => $q->where('id', '>', $after))
            ->orderBy('id')->limit($limit)->get(['id', 'catalog_product_id', 'pack_size', 'barcode', 'nafdac_number', 'status']);
        if ($variants->isEmpty()) {
            return ['rows' => [], 'next_after' => null];
        }
        $ids = $variants->pluck('id')->all();
        $families = CatalogProduct::whereIn('id', $variants->pluck('catalog_product_id')->unique()->values()->all())->get()->keyBy('id');
        $categories = $this->list->categories($families->values());
        $storeCounts = $this->storeCounts($ids);
        $prices = $withPrices ? $this->prices->forVariants($ids) : [];
        $names = $withNames ? $this->storeNames($ids) : [];

        $rows = [];
        foreach ($variants as $variant) {
            $family = $families[$variant->catalog_product_id];
            $base = [
                'family_id' => $family->id, 'variant_id' => $variant->id, 'brand' => $family->brand, 'generic_name' => $family->generic_name,
                'strength' => $family->strength, 'dosage_form' => $family->dosage_form, 'manufacturer' => $family->manufacturer,
                'category' => $categories[$family->id], 'pack_size' => $variant->pack_size, 'barcode' => $variant->barcode,
                'nafdac_number' => $variant->nafdac_number,
                'status' => $family->status === 'archived' || $variant->status === 'archived' ? 'archived' : 'active',
                'store_count' => (int) ($storeCounts[$variant->id] ?? 0),
            ];
            $tail = $withNames ? ['stores' => $names[$variant->id] ?? null] : [];
            if (! $withPrices) {
                $rows[] = $base + $tail;

                continue;
            }
            foreach ($prices[$variant->id] ?? [null] as $stat) {
                $rows[] = $base + [
                    'currency' => $stat['currency'] ?? null, 'price_min' => $stat['min'] ?? null, 'price_avg' => $stat['avg'] ?? null,
                    'price_max' => $stat['max'] ?? null, 'priced_stores' => $stat['stores'] ?? null,
                ] + $tail;
            }
        }

        return ['rows' => $rows, 'next_after' => $variants->count() === $limit ? $variants->last()->id : null];
    }

    /** @return Builder<CatalogVariant> */
    private function variants(array $filters): Builder
    {
        $families = fn (string $status) => $this->list->filtered(['status' => $status] + $filters)->select('catalog_products.id');
        $query = CatalogVariant::query()->whereNull('merged_into_id');

        return match ($filters['status'] ?? 'active') {
            'archived' => $query->whereIn('catalog_product_id', $families('all'))->where(fn (Builder $q) => $q->where('status', 'archived')
                ->orWhereIn('catalog_product_id', CatalogProduct::where('status', 'archived')->select('id'))),
            'all' => $query->whereIn('catalog_product_id', $families('all')),
            default => $query->where('status', 'active')->whereIn('catalog_product_id', $families('active')),
        };
    }

    /** @param list<string> $ids */
    private function storeCounts(array $ids): array
    {
        return DB::table('catalog_matches as m')->join('catalog_observations as o', 'o.id', '=', 'm.observation_id')
            ->whereIn('m.variant_id', $ids)->whereNull('o.removed_at')
            ->groupBy('m.variant_id')->selectRaw('m.variant_id, count(distinct o.store_id) as total')->pluck('total', 'variant_id')->all();
    }

    /**
     * @param  list<string>  $ids
     * @return array<string, string>
     */
    private function storeNames(array $ids): array
    {
        return DB::table('catalog_matches as m')->join('catalog_observations as o', 'o.id', '=', 'm.observation_id')->join('stores as s', 's.id', '=', 'o.store_id')
            ->whereIn('m.variant_id', $ids)->whereNull('o.removed_at')->where('s.is_demo', false)->whereNull('s.deleted_at')
            ->distinct()->orderBy('s.name')->orderBy('s.id')->get(['m.variant_id', 's.id', 's.name'])
            ->groupBy('variant_id')->map(fn ($rows) => self::joinNames($rows->pluck('name')->map(fn ($name) => (string) $name)->all()))->all();
    }

    /** @param list<string> $names */
    private static function joinNames(array $names): string
    {
        $shown = array_slice($names, 0, self::NAME_LIMIT);
        $more = count($names) - count($shown);

        return implode('; ', $shown).($more > 0 ? "; +{$more} more" : '');
    }
}
