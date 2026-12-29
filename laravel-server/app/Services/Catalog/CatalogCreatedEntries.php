<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogMatch;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;

class CatalogCreatedEntries
{
    public function __construct(private readonly CatalogDecisionApplier $decisions) {}

    /**
     * @param  list<array{family_id?: string, variant_id?: string}>  $created
     * @param  list<string>  $releasingObservationIds
     */
    public function release(array $created, array $releasingObservationIds): void
    {
        $referenced = $this->decisions->referencedIds();
        foreach (array_filter(array_column($created, 'variant_id')) as $id) {
            $inUse = CatalogMatch::where('variant_id', $id)->whereNotIn('observation_id', $releasingObservationIds)->exists();
            $untouched = CatalogVariant::whereKey($id)->where('origin', 'auto')->whereNull('greenbook_product_id')->exists();
            if (! isset($referenced[$id]) && ! $inUse && $untouched) {
                CatalogMatch::where('variant_id', $id)->update(['variant_id' => null]);
                CatalogFieldValue::where('owner_type', 'variant')->where('owner_id', $id)->delete();
                CatalogVariant::whereKey($id)->delete();
            }
        }
        foreach (array_filter(array_column($created, 'family_id')) as $id) {
            $auto = CatalogProduct::whereKey($id)->where('origin', 'auto')->exists();
            if (! isset($referenced[$id]) && $auto && ! CatalogVariant::where('catalog_product_id', $id)->exists()) {
                CatalogFieldValue::where('owner_type', 'product')->where('owner_id', $id)->delete();
                CatalogProduct::whereKey($id)->delete();
            }
        }
    }
}
