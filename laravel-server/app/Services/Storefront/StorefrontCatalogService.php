<?php

namespace App\Services\Storefront;

use App\Models\Category;
use App\Models\Product;
use App\Models\Store;
use App\Models\Storefront;
use App\Support\StorefrontThemes;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class StorefrontCatalogService
{
    public const MAX_STOREFRONT_PRODUCTS = 50;

    public const PER_PAGE = 50;

    private const MAX_REQUESTED_IDS = 100;

    public const FEATURED_PRODUCT_COUNT = 8;

    public const BEST_SELLER_WINDOW_DAYS = 90;

    public const BEST_SELLER_UNITS_WEIGHT = 0.5;

    public const BEST_SELLER_REVENUE_WEIGHT = 0.5;

    public const NOT_SOLD_PAYMENT_STATUSES = ['failed', 'refunded'];

    private const BEST_SELLER_SCORE_SQL = '(? * COALESCE(best_sellers.units / NULLIF(best_seller_peaks.max_units, 0), 0)'
        .' + ? * COALESCE(best_sellers.revenue / NULLIF(best_seller_peaks.max_revenue, 0), 0))';

    public function __construct(
        private readonly StorefrontEntitlements $entitlements,
        private readonly StorefrontBranchSlugs $branchSlugs,
        private readonly StorefrontSizeGroupCatalog $sizeGroups,
    ) {}

    public function storefrontEnabled(Store $store): bool
    {
        return $store->online_store_enabled && $this->entitlements->forStore($store)['storefront_enabled'];
    }

    public function storeCurrency(Store $store): string
    {
        return strtoupper((string) ($store->currency ?: config('payment.currency', 'NGN')));
    }

    public function resolveStorefront(string $slug): ?Storefront
    {
        $storefront = Storefront::where('slug', $slug)->first();
        if ($storefront) {
            return $storefront;
        }

        $store = Store::where('store_slug', $slug)->first();
        if (! $store) {
            return null;
        }

        return $this->storefrontForStore($store);
    }

    /**
     * The owner's storefront row, created lazily from this store on first use.
     * The caller must ensure the store has a slug: storefronts.slug is not nullable.
     */
    public function storefrontForStore(Store $store): Storefront
    {
        return Storefront::firstOrCreate(
            ['user_id' => $store->user_id],
            [
                'slug' => $store->store_slug,
                'name' => $store->name,
                'primary_store_id' => $store->id,
                'theme' => StorefrontThemes::DEFAULT,
                'is_active' => true,
            ]
        );
    }

    /**
     * @return Collection<int, Store>
     */
    public function getStorefrontBranches(Storefront $storefront): Collection
    {
        return Store::where('user_id', $storefront->user_id)
            ->where('online_store_enabled', true)
            ->get();
    }

    public function resolveBranch(
        Storefront $storefront,
        ?string $branchId = null,
        ?string $requestedSlug = null,
        bool $requireExplicitMatch = false,
    ): ?Store {
        $branches = $this->getStorefrontBranches($storefront);
        if ($branches->isEmpty()) {
            return null;
        }

        if ($branchId) {
            $matched = $branches->firstWhere('id', $branchId);

            if (! $matched) {
                $slugs = $this->branchSlugs->forBranches($branches);
                $matched = $branches->first(fn (Store $branch) => $slugs[$branch->id] === $branchId || $branch->store_slug === $branchId);
            }

            if ($matched || $requireExplicitMatch) {
                return $matched;
            }
        }

        if ($requestedSlug) {
            $matched = $branches->firstWhere('store_slug', $requestedSlug);
            if ($matched) {
                return $matched;
            }
        }

        if ($storefront->primary_store_id) {
            $matched = $branches->firstWhere('id', $storefront->primary_store_id);
            if ($matched) {
                return $matched;
            }
        }

        return $branches->first();
    }

    /**
     * @return Builder<Product>
     */
    public function storeProducts(Store $store): Builder
    {
        return Product::where('user_id', $store->user_id)
            ->where(fn ($q) => $q->where('store_id', $store->id)->orWhereNull('store_id'))
            ->where('show_online', true)
            ->where('is_controlled', false)
            ->where(fn ($q) => $q->where('is_addon', false)->orWhereNull('is_addon'));
    }

    /**
     * @return Collection<int, Product>
     */
    public function getLandingProducts(Store $store, int $limit = self::MAX_STOREFRONT_PRODUCTS): Collection
    {
        return $this->withActiveAddons($this->rankedListing($store), $store)
            ->select('products.*')
            ->withStockAt($store->id)
            ->inStockFirstAt($store->id)
            ->orderByRaw(self::BEST_SELLER_SCORE_SQL.' DESC', self::bestSellerWeights())
            ->orderBy('products.name')
            ->limit($limit)
            ->get();
    }

    /**
     * The landing list by dish: each size group is one item carrying its sizes and counts once toward the limit.
     *
     * @return Collection<int, Product>
     */
    public function getLandingDishes(Store $store, int $limit = self::MAX_STOREFRONT_PRODUCTS): Collection
    {
        $sizes = $this->withActiveAddons($this->storeProducts($store), $store)->withStockAt($store->id);

        return $this->sizeGroups->top($this->rankedListing($store), $sizes, $store->id, self::BEST_SELLER_SCORE_SQL, self::bestSellerWeights(), $limit);
    }

    public function listedProductCount(Store $store, bool $groupSizes = false): int
    {
        return $groupSizes
            ? (int) $this->storeProducts($store)->selectRaw(StorefrontSizeGroupCatalog::DISH_COUNT_SQL.' AS dishes')->value('dishes')
            : $this->storeProducts($store)->count();
    }

    /**
     * @return array<int, string>
     */
    public function featuredProductIds(Store $store): array
    {
        return $this->getLandingDishes($store, self::FEATURED_PRODUCT_COUNT)->pluck('id')->all();
    }

    /** @return array<int, float> */
    private static function bestSellerWeights(): array
    {
        return [self::BEST_SELLER_UNITS_WEIGHT, self::BEST_SELLER_REVENUE_WEIGHT];
    }

    /** @return Builder<Product> */
    private function rankedListing(Store $store): Builder
    {
        $sales = $this->bestSellerTotals($store);
        $peaks = DB::query()->fromSub($sales, 'totals')
            ->selectRaw('MAX(units) AS max_units, MAX(revenue) AS max_revenue');

        return $this->storeProducts($store)
            ->leftJoinSub($sales, 'best_sellers', 'best_sellers.product_id', '=', 'products.id')
            ->crossJoinSub($peaks, 'best_seller_peaks');
    }

    private function bestSellerTotals(Store $store): QueryBuilder
    {
        return DB::table('sale_items')
            ->join('sales', 'sales.id', '=', 'sale_items.sale_id')
            ->whereIn('sale_items.product_id', $this->storeProducts($store)->select('products.id'))
            ->where(fn ($q) => $q->where('sales.store_id', $store->id)->orWhereNull('sales.store_id'))
            ->where('sales.transaction_date', '>=', now()->utc()->subDays(self::BEST_SELLER_WINDOW_DAYS))
            ->whereNotIn('sales.payment_status', self::NOT_SOLD_PAYMENT_STATUSES)
            ->whereNull('sales.deleted_at')
            ->whereNull('sale_items.deleted_at')
            ->groupBy('sale_items.product_id')
            ->selectRaw('sale_items.product_id, SUM(sale_items.quantity) * 1.0 AS units, SUM(sale_items.total_price) * 1.0 AS revenue');
    }

    /**
     * @return array<int, string>|null null when the request named no ids at all
     */
    public function parseRequestedIds(mixed $raw): ?array
    {
        if (! is_string($raw) || trim($raw) === '') {
            return null;
        }

        return array_slice(array_values(array_unique(array_filter(array_map('trim', explode(',', $raw))))), 0, self::MAX_REQUESTED_IDS);
    }

    /**
     * @param  array<int, string>|null  $ids
     * @return LengthAwarePaginator<int, Product>
     */
    public function paginateProducts(
        Store $store,
        ?string $search = null,
        ?string $categoryId = null,
        int $perPage = self::PER_PAGE,
        ?array $ids = null,
        bool $groupSizes = false,
    ): LengthAwarePaginator {
        $perPage = max(1, min(100, $perPage));
        $query = $this->storeProducts($store);

        if ($ids !== null) {
            $query->whereIn('products.id', $ids);
        }

        if ($search !== null && trim($search) !== '') {
            $term = '%'.trim($search).'%';
            $query->where(function (Builder $q) use ($term) {
                $q->where('name', 'LIKE', $term)
                    ->orWhere('generic_name', 'LIKE', $term)
                    ->orWhere('barcode', 'LIKE', $term)
                    ->orWhere('variant_group', 'LIKE', $term);
            });
        }

        if ($categoryId !== null && trim($categoryId) !== '') {
            $query->where('category_id', $categoryId);
        }

        if ($groupSizes && $ids === null) {
            $sizes = $this->withActiveAddons($this->storeProducts($store), $store)->withStockAt($store->id);

            return $this->sizeGroups->paginate($query, $sizes, $store->id, $perPage);
        }

        return $this->withActiveAddons($query, $store)->withStockAt($store->id)
            ->inStockFirstAt($store->id)
            ->orderBy('name')
            ->paginate($perPage);
    }

    /**
     * Categories with at least one public online product on this store, counted per dish when sizes are grouped.
     *
     * @return Collection<int, array{id: string, name: string, count: int}>
     */
    public function getStoreCategories(Store $store, bool $groupSizes = false): Collection
    {
        $categoryIds = $this->storeProducts($store)
            ->whereNotNull('category_id')
            ->selectRaw('category_id, '.($groupSizes ? StorefrontSizeGroupCatalog::DISH_COUNT_SQL : 'count(*)').' as product_count')
            ->groupBy('category_id')
            ->pluck('product_count', 'category_id');

        if ($categoryIds->isEmpty()) {
            return collect();
        }

        return Category::whereIn('id', $categoryIds->keys())
            ->orderBy('name')
            ->get(['id', 'name'])
            ->map(fn (Category $cat) => [
                'id' => (string) $cat->id,
                'name' => (string) $cat->name,
                'count' => (int) ($categoryIds[$cat->id] ?? 0),
            ]);
    }

    /**
     * @param  Builder<Product>  $query
     * @return Builder<Product>
     */
    public function applyAddonProductScope(Builder $query, Store $store): Builder
    {
        return $query
            ->whereNull('products.deleted_at')
            ->where('products.user_id', $store->user_id)
            ->where(fn ($sq) => $sq->where('products.store_id', $store->id)->orWhereNull('products.store_id'))
            ->where('products.is_addon', true)
            ->where('products.is_controlled', false);
    }

    /**
     * @param  Builder<Product>  $query
     * @return Builder<Product>
     */
    private function withActiveAddons(Builder $query, Store $store): Builder
    {
        return $query->with([
            'category',
            'addonLinks' => fn (HasMany $q) => $q
                ->whereNull('product_addons.deleted_at')
                ->where('product_addons._deleted', false)
                ->orderBy('product_addons.sort_order'),
            'addonLinks.addonProduct' => fn (BelongsTo $q) => $this
                ->applyAddonProductScope($q->getQuery(), $store)
                ->withStockAt($store->id),
        ]);
    }
}
