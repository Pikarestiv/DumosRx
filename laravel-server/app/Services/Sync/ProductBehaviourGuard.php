<?php

namespace App\Services\Sync;

use App\Models\Store;
use App\Support\StoreTypes;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

/** Corrects menu-item flags a pushed product row may not carry; see laravel-server/AGENTS.md, "Menu-item product flags". */
class ProductBehaviourGuard
{
    private const VARIANT_GROUP_MAX = 100;

    /** @var array<string, string|null> */
    private array $storeTypes = [];

    public function corrects(string $table, Model $model): bool
    {
        if ($table !== 'products') {
            return false;
        }

        $corrected = $this->normalizesVariantGroup($model);

        if ($model->getAttribute('is_addon')
            && ($this->belongsToKnownNonRestaurant($model) || $this->hasActiveChildAddons($model))) {
            $model->setAttribute('is_addon', null);
            $corrected = true;
        }

        if ($model->getAttribute('track_stock') === false
            && ($this->belongsToKnownPharmacy($model) || $this->switchesOffWithStockOnHand($model))) {
            $model->setAttribute('track_stock', true);
            $corrected = true;
        }

        if ($this->normalizesDefaultCostPrice($model)) {
            $corrected = true;
        }

        if ($this->normalizesUnitTracking($model)) {
            $corrected = true;
        }

        return $corrected;
    }

    /** Device tracking (device-tracking design 4.2): 'imei', 'serial' or null, and never on an untracked product. */
    private function normalizesUnitTracking(Model $model): bool
    {
        $raw = $model->getAttribute('unit_tracking');
        if ($raw === null) {
            return false;
        }

        $normal = in_array($raw, ['imei', 'serial'], true) && $model->getAttribute('track_stock') !== false ? $raw : null;
        if ($normal === $raw) {
            return false;
        }

        $model->setAttribute('unit_tracking', $normal);

        return true;
    }

    private function normalizesVariantGroup(Model $model): bool
    {
        $raw = $model->getAttribute('variant_group');
        if ($raw === null) {
            return false;
        }

        $normal = mb_substr(mb_strtolower(trim((string) $raw)), 0, self::VARIANT_GROUP_MAX);
        $normal = $normal === '' ? null : $normal;
        if ($normal === $raw) {
            return false;
        }

        $model->setAttribute('variant_group', $normal);

        return true;
    }

    private function normalizesDefaultCostPrice(Model $model): bool
    {
        $raw = $model->getAttribute('default_cost_price');
        if ($raw === null) {
            return false;
        }
        if ($raw === '' || ! is_numeric($raw) || (float) $raw < 0) {
            $model->setAttribute('default_cost_price', null);

            return true;
        }

        return false;
    }

    private function resolvedStoreType(Model $model): ?string
    {
        $storeId = $model->getAttribute('store_id');
        if (! $storeId) {
            return null;
        }

        $storeId = (string) $storeId;
        if (! array_key_exists($storeId, $this->storeTypes)) {
            $store = Store::find($storeId);
            $this->storeTypes[$storeId] = $store ? StoreTypes::normalize($store->store_type) : null;
        }

        return $this->storeTypes[$storeId];
    }

    private function belongsToKnownPharmacy(Model $model): bool
    {
        return $this->resolvedStoreType($model) === 'pharmacy';
    }

    private function belongsToKnownNonRestaurant(Model $model): bool
    {
        $type = $this->resolvedStoreType($model);

        return $type !== null && $type !== 'restaurant';
    }

    private function switchesOffWithStockOnHand(Model $model): bool
    {
        if ($model->exists && $model->getOriginal('track_stock') === false) {
            return false;
        }

        return (float) DB::table('stock_batches')
            ->where('product_id', $model->getKey())
            ->where('is_active', true)
            ->whereNull('deleted_at')
            ->sum('quantity') > 0;
    }

    private function hasActiveChildAddons(Model $model): bool
    {
        $productId = $model->getKey();
        if (! $productId) {
            return false;
        }

        return DB::table('product_addons')
            ->where('parent_product_id', $productId)
            ->whereNull('deleted_at')
            ->where('_deleted', false)
            ->exists();
    }
}
