<?php

namespace App\Services\Web;

use App\Support\LineNesting;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/** A recent transaction's lines for the web dashboard: product lines, then service lines in the same shape. */
final class RecentTransactionLines
{
    public static function forSale(string $saleId): Collection
    {
        $rawProducts = DB::table('sale_items')
            ->where('sale_id', $saleId)
            ->leftJoin('products', 'sale_items.product_id', '=', 'products.id')
            ->select(
                'sale_items.*',
                DB::raw('COALESCE(sale_items.product_name, products.name) as medicine_name'),
                DB::raw("'product' as item_type"),
            )
            ->orderByRaw('CASE WHEN sale_items.parent_line_id IS NULL THEN 0 ELSE 1 END')
            ->orderBy('sale_items.created_at')
            ->orderBy('sale_items.id')
            ->get();

        $products = LineNesting::parentsBeforeChildren($rawProducts);

        $services = DB::table('sale_services')
            ->where('sale_id', $saleId)
            ->where('_deleted', 0)
            ->whereNull('deleted_at')
            ->select('id', 'sale_id', 'service_id', 'quantity', 'unit_price', 'total_price', 'service_name as medicine_name', DB::raw("'service' as item_type"))
            ->get();

        return $products->concat($services)->values();
    }
}
