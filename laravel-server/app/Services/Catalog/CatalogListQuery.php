<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogProduct;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Pagination\LengthAwarePaginator as Paginator;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class CatalogListQuery
{
    public const PER_PAGE = 50;

    private const SOURCES = ['You', 'NAFDAC', 'Suggestions', 'Store'];

    private const FIELDS = ['brand', 'generic_name', 'strength', 'dosage_form', 'manufacturer', 'category'];

    public function __construct(
        private readonly CatalogPossibleMatches $matches,
        private readonly CatalogPriceStats $prices,
    ) {}

    public function paginate(array $filters, int $page, int $perPage = self::PER_PAGE): LengthAwarePaginator
    {
        $paginator = $this->filtered($filters)->orderBy('brand')->orderBy('id')
            ->paginate($perPage, ['*'], 'page', max(1, $page));
        $families = $paginator->getCollection();
        $ids = $families->pluck('id')->all();

        $variantCounts = $this->variantCounts($ids);
        $storeCounts = $this->storeCounts($ids);
        $values = $this->fieldValues($ids);
        $nafdacCategories = $this->nafdacCategories($ids);
        $prices = $this->prices->forFamilies($ids);
        $reviewIds = array_flip($this->matches->familiesNeedingReview($ids));

        /** @var Collection<int, array<string, mixed>> $rows */
        $rows = $families->map(function (CatalogProduct $family) use ($variantCounts, $storeCounts, $values, $nafdacCategories, $reviewIds, $prices): array {
            $own = $values->get($family->id, collect());
            $row = ['id' => $family->id];
            $provenance = [];
            $needsReview = isset($reviewIds[$family->id]);
            foreach (self::FIELDS as $field) {
                $candidates = $own->where('field', $field);
                if ($field === 'category') {
                    $candidates = $candidates->whereIn('source', ['You', 'NAFDAC']);
                }
                [$source, $unresolved] = $this->best($candidates);
                $needsReview = $needsReview || $unresolved;
                $row[$field] = $field === 'category'
                    ? $this->category($candidates, $family, $nafdacCategories->get($family->id))
                    : $family->{$field};
                $provenance[$field] = $source ?? ($field === 'category' && $nafdacCategories->has($family->id) ? 'NAFDAC' : null);
            }

            return $row + [
                'variant_count' => (int) ($variantCounts[$family->id] ?? 0),
                'store_count' => (int) ($storeCounts[$family->id] ?? 0),
                'price' => $prices[$family->id] ?? [],
                'status' => $family->status,
                'provenance' => $provenance,
                'needs_review' => $needsReview,
            ];
        });

        return new Paginator($rows, $paginator->total(), $perPage, $paginator->currentPage());
    }

    /**
     * @param  Collection<int, CatalogProduct>  $families
     * @return array<string, string>
     */
    public function categories(Collection $families): array
    {
        $ids = $families->pluck('id')->all();
        $values = $this->fieldValues($ids);
        $nafdac = $this->nafdacCategories($ids);

        return $families->mapWithKeys(fn (CatalogProduct $family) => [$family->id => $this->category(
            $values->get($family->id, collect())->where('field', 'category')->whereIn('source', ['You', 'NAFDAC']),
            $family,
            $nafdac->get($family->id),
        )])->all();
    }

    /** @return Builder<CatalogProduct> */
    public function filtered(array $filters): Builder
    {
        $query = CatalogProduct::query()->whereNull('merged_into_id');
        $status = $filters['status'] ?? 'active';
        if ($status !== 'all') {
            $query->where('status', $status === 'archived' ? 'archived' : 'active');
        }
        if (in_array($filters['missing'] ?? null, CatalogMissingCounts::KINDS, true)) {
            CatalogMissingCounts::apply($query, $filters['missing']);
        }
        if (in_array($filters['source'] ?? null, self::SOURCES, true)) {
            $this->fromSource($query, $filters['source']);
        }
        $search = trim((string) ($filters['search'] ?? ''));
        if ($search !== '') {
            $this->search($query, $search);
        }

        return $query;
    }

    /** @param Builder<CatalogProduct> $query */
    private function fromSource(Builder $query, string $source): void
    {
        $query->where(function (Builder $q) use ($source) {
            $q->whereExists(fn ($e) => $e->select(DB::raw(1))->from('catalog_field_values as fv')->where('fv.source', $source)
                ->where(fn ($w) => $w->where(fn ($o) => $o->where('fv.owner_type', 'product')->whereColumn('fv.owner_id', 'catalog_products.id'))
                    ->orWhere(fn ($o) => $o->where('fv.owner_type', 'variant')->whereIn('fv.owner_id', fn ($v) => $v->select('id')->from('catalog_variants')->whereColumn('catalog_product_id', 'catalog_products.id')))));
            if ($source === 'NAFDAC') {
                $q->orWhereExists(fn ($e) => $e->select(DB::raw(1))->from('catalog_variants as v')->whereColumn('v.catalog_product_id', 'catalog_products.id')->whereNotNull('v.greenbook_product_id'));
            }
            if ($source === 'Store') {
                $q->orWhereExists(fn ($e) => $e->select(DB::raw(1))->from('catalog_variants as v')->join('catalog_matches as m', 'm.variant_id', '=', 'v.id')
                    ->whereColumn('v.catalog_product_id', 'catalog_products.id'));
            }
        });
    }

    /** @param Builder<CatalogProduct> $query */
    private function search(Builder $query, string $term): void
    {
        $contains = '%'.self::escape($term).'%';
        $prefix = self::escape($term).'%';
        $lead = CatalogNormalizer::leadWord($term);
        $strength = CatalogNormalizer::strength($term);

        $query->where(function (Builder $q) use ($contains, $prefix, $lead, $strength, $term) {
            $q->whereRaw("catalog_products.brand like ? escape '!'", [$contains])
                ->orWhereRaw("catalog_products.generic_name like ? escape '!'", [$contains]);
            if ($lead !== '') {
                $q->orWhereRaw("catalog_products.name_key like ? escape '!'", [self::escape($lead).'%']);
            }
            if ($strength !== '' && preg_match('/\d/', $strength) === 1) {
                $q->orWhere('catalog_products.strength_key', $strength);
            }
            $q->orWhereExists(fn ($e) => $e->select(DB::raw(1))->from('catalog_variants as v')
                ->whereColumn('v.catalog_product_id', 'catalog_products.id')->whereNull('v.merged_into_id')
                ->where(fn ($w) => $w->where('v.barcode', $term)
                    ->orWhereRaw("v.barcode like ? escape '!'", [$prefix])
                    ->orWhereRaw("v.nafdac_number like ? escape '!'", [$prefix])));
        });
    }

    private static function escape(string $value): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $value);
    }

    /** @return array{0: ?string, 1: bool} */
    private function best(Collection $candidates): array
    {
        $source = collect(self::SOURCES)->first(fn (string $s) => $candidates->contains('source', $s));
        if ($source === null) {
            return [null, false];
        }
        $distinct = $candidates->where('source', $source)->map(fn ($c) => mb_strtolower(trim($c->value)))->unique()->count();

        return [$source, $distinct > 1];
    }

    private function category(Collection $candidates, CatalogProduct $family, ?string $nafdac): string
    {
        foreach (['You', 'NAFDAC'] as $source) {
            $value = $candidates->where('source', $source)->first()?->value;
            if ($value !== null) {
                return $value;
            }
        }

        return trim((string) $family->category) !== '' ? $family->category : ($nafdac ?? CatalogFieldResolver::UNCATEGORISED);
    }

    private function variantCounts(array $ids): Collection
    {
        return DB::table('catalog_variants')->whereIn('catalog_product_id', $ids)->whereNull('merged_into_id')->where('status', 'active')
            ->groupBy('catalog_product_id')->selectRaw('catalog_product_id, count(*) as total')->pluck('total', 'catalog_product_id');
    }

    private function storeCounts(array $ids): Collection
    {
        return DB::table('catalog_matches as m')->join('catalog_variants as v', 'v.id', '=', 'm.variant_id')
            ->join('catalog_observations as o', 'o.id', '=', 'm.observation_id')
            ->whereIn('v.catalog_product_id', $ids)->whereNull('o.removed_at')
            ->groupBy('v.catalog_product_id')->selectRaw('v.catalog_product_id as family_id, count(distinct o.store_id) as total')->pluck('total', 'family_id');
    }

    private function fieldValues(array $ids): Collection
    {
        return DB::table('catalog_field_values')->where('owner_type', 'product')->whereIn('owner_id', $ids)->whereIn('field', self::FIELDS)
            ->get(['owner_id', 'field', 'value', 'source'])->groupBy('owner_id');
    }

    private function nafdacCategories(array $ids): Collection
    {
        return DB::table('catalog_variants as v')->join('nafdac_products as n', 'n.greenbook_product_id', '=', 'v.greenbook_product_id')
            ->whereIn('v.catalog_product_id', $ids)->whereNull('v.merged_into_id')->whereNotNull('n.category')->where('n.category', '!=', '')
            ->orderBy('n.greenbook_product_id')->get(['v.catalog_product_id', 'n.category'])->groupBy('catalog_product_id')->map(fn ($rows) => $rows->first()->category);
    }
}
