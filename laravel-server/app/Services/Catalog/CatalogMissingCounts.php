<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogProduct;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

class CatalogMissingCounts
{
    public const CACHE_KEY = 'catalog:missing-counts';

    public const KINDS = ['category', 'barcode', 'nafdac', 'details'];

    /** @return array{category: int, barcode: int, nafdac: int, details: int} */
    public static function get(): array
    {
        return Cache::get(self::CACHE_KEY) ?? self::refresh();
    }

    /** @return array{category: int, barcode: int, nafdac: int, details: int} */
    public static function refresh(): array
    {
        $counts = [];
        foreach (self::KINDS as $kind) {
            $counts[$kind] = self::apply(CatalogProduct::query()->where('status', 'active')->whereNull('merged_into_id'), $kind)->count();
        }
        Cache::forever(self::CACHE_KEY, $counts);

        return $counts;
    }

    public static function apply(Builder $query, string $kind): Builder
    {
        return match ($kind) {
            'category' => $query->where(self::blank('catalog_products.category'))
                ->whereNotExists(fn ($q) => $q->select(DB::raw(1))->from('catalog_field_values as fv')
                    ->whereColumn('fv.owner_id', 'catalog_products.id')->where('fv.owner_type', 'product')
                    ->where('fv.field', 'category')->whereIn('fv.source', ['You', 'NAFDAC']))
                ->whereNotExists(fn ($q) => $q->select(DB::raw(1))->from('catalog_variants as v')
                    ->join('nafdac_products as n', 'n.greenbook_product_id', '=', 'v.greenbook_product_id')
                    ->whereColumn('v.catalog_product_id', 'catalog_products.id')->whereNull('v.merged_into_id')
                    ->whereNotNull('n.category')->where('n.category', '!=', '')),
            'barcode' => $query->whereNotExists(self::variantWith(fn ($q) => $q->whereNotNull('v.barcode')->where('v.barcode', '!=', ''))),
            'nafdac' => $query->whereNotExists(self::variantWith(fn ($q) => $q->where(fn ($w) => $w
                ->where(fn ($n) => $n->whereNotNull('v.nafdac_number')->where('v.nafdac_number', '!=', ''))
                ->orWhereNotNull('v.greenbook_product_id')))),
            'details' => $query->where(fn ($q) => $q->where(self::blank('catalog_products.generic_name'))
                ->orWhere(self::blank('catalog_products.strength'))
                ->orWhere(self::blank('catalog_products.dosage_form'))
                ->orWhere(self::blank('catalog_products.manufacturer'))),
            default => throw new InvalidArgumentException("Unknown missing kind {$kind}."),
        };
    }

    private static function blank(string $column): \Closure
    {
        return fn ($q) => $q->whereNull($column)->orWhere($column, '');
    }

    private static function variantWith(\Closure $condition): \Closure
    {
        return fn ($q) => $q->select(DB::raw(1))->from('catalog_variants as v')
            ->whereColumn('v.catalog_product_id', 'catalog_products.id')->whereNull('v.merged_into_id')->where($condition);
    }
}
