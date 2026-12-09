<?php

namespace App\Services\Sync;

use App\Models\ProductAddon;
use App\Models\Store;
use App\Support\StoreTypes;
use Illuminate\Database\UniqueConstraintViolationException;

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

    public function includeInPull(bool $isSuperAdmin, ?array $tenantScope): bool
    {
        if ($isSuperAdmin) {
            return true;
        }

        if ($tenantScope === null || $tenantScope['storeIds'] === []) {
            return false;
        }

        return Store::withTrashed()
            ->whereIn('id', $tenantScope['storeIds'])
            ->pluck('store_type')
            ->contains(fn ($type) => StoreTypes::normalize($type) === 'restaurant');
    }

    public function saveOrRecoverConflict(
        ProductAddon $model,
        PushRowWriter $rowWriter,
        array $payload,
        array &$hasSyncedAtCache,
        $now,
    ): ?ProductAddon {
        try {
            $model->save();

            return null;
        } catch (UniqueConstraintViolationException $e) {
            $winner = ProductAddon::withTrashed()
                ->where('parent_product_id', $model->parent_product_id)
                ->where('addon_product_id', $model->addon_product_id)
                ->lockForUpdate()
                ->first();

            if (! $winner) {
                throw $e;
            }

            $rowWriter->reviveConflictTarget($winner, 'product_addons', $payload, $hasSyncedAtCache, $now);

            return $winner;
        }
    }

    public function reviveIfDeleted(ProductAddon $model): void
    {
        if (! $model->trashed() && ! $model->getAttribute('_deleted')) {
            return;
        }
        $model->setAttribute('_deleted', false);
        if ($model->trashed()) {
            $model->restore();
        } else {
            $model->save();
        }
    }
}
