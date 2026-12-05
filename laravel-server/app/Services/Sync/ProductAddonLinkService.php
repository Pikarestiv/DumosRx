<?php

namespace App\Services\Sync;

use App\Models\ProductAddon;

class ProductAddonLinkService
{
    public function upsertLink(
        string $parentProductId,
        string $addonProductId,
        ?string $storeId,
        ?float $priceOverride,
        int $sortOrder = 0,
        ?string $preferredId = null,
    ): ProductAddon {
        $existing = ProductAddon::withTrashed()
            ->where('parent_product_id', $parentProductId)
            ->where('addon_product_id', $addonProductId)
            ->first();

        if ($existing) {
            if ($existing->trashed()) {
                $existing->restore();
            }
            $existing->store_id = $storeId ?? $existing->store_id;
            $existing->price_override = $priceOverride !== null ? number_format($priceOverride, 2, '.', '') : null;
            $existing->sort_order = $sortOrder;
            $existing->_deleted = false;
            $existing->_version = ((int) $existing->_version) + 1;
            $existing->_synced_at = now();
            $existing->save();

            return $existing;
        }

        $attributes = [
            'store_id' => $storeId,
            'parent_product_id' => $parentProductId,
            'addon_product_id' => $addonProductId,
            'price_override' => $priceOverride !== null ? number_format($priceOverride, 2, '.', '') : null,
            'sort_order' => $sortOrder,
            '_version' => 1,
            '_synced' => false,
            '_synced_at' => now(),
            '_deleted' => false,
        ];
        if ($preferredId !== null) {
            $attributes['id'] = $preferredId;
        }

        return ProductAddon::create($attributes);
    }
}
