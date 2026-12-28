<?php

namespace App\Services\Storefront;

use App\Models\Product;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/** Pages the catalog by dish: each size group (variant_group) is one item carrying its sizes; see laravel-server/AGENTS.md, "Storefront size-group cards". */
class StorefrontSizeGroupCatalog
{
    public const DISH_COUNT_SQL = 'COUNT(DISTINCT CASE WHEN variant_group IS NULL THEN id END) + COUNT(DISTINCT variant_group)';

    /**
     * @param  Builder<Product>  $matching  the filtered listing that decides which dishes appear
     * @param  Builder<Product>  $sizes  the unfiltered listing, eager loads included, that every size is read from
     * @return LengthAwarePaginator<int, Product>
     */
    public function paginate(Builder $matching, Builder $sizes, string $storeId, int $perPage): LengthAwarePaginator
    {
        $dishes = $this->dishes($matching, $matching->clone()->select('products.id'), $storeId)
            ->orderByDesc('stocked')
            ->orderBy('dish_name')
            ->orderBy('first_id')
            ->paginate($perPage);

        return $dishes->setCollection($this->hydrate(collect($dishes->items()), $sizes));
    }

    /**
     * The top dishes by in stock first, then the summed score of their sizes, then name; a dish is atomic under the limit.
     *
     * @param  Builder<Product>  $matching  the listing, joined to whatever the score reads
     * @param  Builder<Product>  $sizes  the unfiltered listing, eager loads included, that every size is read from
     * @param  array<int, mixed>  $scoreBindings
     * @return Collection<int, Product>
     */
    public function top(Builder $matching, Builder $sizes, string $storeId, string $scoreSql, array $scoreBindings, int $limit): Collection
    {
        $rows = $this->dishes($matching, $sizes->clone()->select('products.id'), $storeId)
            ->selectRaw('SUM('.$scoreSql.') AS score', $scoreBindings)
            ->orderByDesc('stocked')
            ->orderByDesc('score')
            ->orderBy('dish_name')
            ->orderBy('first_id')
            ->limit($limit)
            ->get();

        return $this->hydrate($rows, $sizes);
    }

    /**
     * @param  Builder<Product>  $matching
     * @param  Builder<Product>  $stockIds  the products whose stock is summed, kept free of the ranking joins
     */
    private function dishes(Builder $matching, Builder $stockIds, string $storeId): QueryBuilder
    {
        return $matching->clone()->toBase()
            ->leftJoinSub($this->stockTotals($storeId, $stockIds), 'size_stock', 'size_stock.product_id', '=', 'products.id')
            ->selectRaw('products.variant_group, MIN(products.id) AS first_id')
            ->selectRaw('MAX(CASE WHEN products.track_stock = 0 OR COALESCE(size_stock.quantity, 0) > 0 THEN 1 ELSE 0 END) AS stocked')
            ->selectRaw('LOWER(COALESCE(products.variant_group, MIN(products.name))) AS dish_name')
            ->groupBy('products.variant_group')
            ->groupByRaw('CASE WHEN products.variant_group IS NULL THEN products.id END');
    }

    /**
     * @param  Collection<int, \stdClass>  $rows
     * @param  Builder<Product>  $sizes
     * @return Collection<int, Product>
     */
    private function hydrate(Collection $rows, Builder $sizes): Collection
    {
        $groups = $rows->pluck('variant_group')->reject(fn (?string $group) => $group === null)->values();
        $products = $sizes
            ->where(fn (Builder $q) => $q
                ->whereIn('products.id', $rows->whereNull('variant_group')->pluck('first_id'))
                ->orWhereIn('products.variant_group', $groups))
            ->when($groups->isNotEmpty(), fn (Builder $q) => $q->selectRaw($this->groupKeySql($groups->count()), $groups->flatMap(fn (string $group) => [$group, $group])->all()))
            ->get();
        $byId = $products->keyBy('id');
        $byGroup = $products->whereNotNull('size_group_key')->groupBy('size_group_key');

        return $rows
            ->map(fn (\stdClass $row) => $row->variant_group === null
                ? $byId->get($row->first_id)
                : $this->dish($byGroup->get($row->variant_group)))
            ->filter()
            ->values();
    }

    private function groupKeySql(int $groups): string
    {
        return 'CASE'.str_repeat(' WHEN products.variant_group = ? THEN ?', $groups).' END AS size_group_key';
    }

    /** @param  Collection<int, Product>|null  $sizes */
    private function dish(?Collection $sizes): ?Product
    {
        if ($sizes === null || $sizes->isEmpty()) {
            return null;
        }

        $ordered = $sizes->sortBy([
            fn (Product $a, Product $b) => (float) $a->selling_price <=> (float) $b->selling_price,
            fn (Product $a, Product $b) => strcasecmp((string) $a->strength, (string) $b->strength),
            fn (Product $a, Product $b) => strcasecmp((string) $a->name, (string) $b->name),
            fn (Product $a, Product $b) => strcmp((string) $a->id, (string) $b->id),
        ])->values();

        return (clone $ordered->first())->setRelation('sizes', $ordered);
    }

    /** @param  Builder<Product>  $productIds */
    private function stockTotals(string $storeId, Builder $productIds): QueryBuilder
    {
        return DB::table('stock_batches')
            ->whereIn('stock_batches.product_id', $productIds)
            ->where(fn ($q) => $q->where('stock_batches.store_id', $storeId)->orWhereNull('stock_batches.store_id'))
            ->groupBy('stock_batches.product_id')
            ->selectRaw('stock_batches.product_id, SUM(stock_batches.quantity) AS quantity');
    }
}
