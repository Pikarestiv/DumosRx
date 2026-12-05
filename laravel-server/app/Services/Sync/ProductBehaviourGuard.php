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
            && ($this->belongsToKnownNonRestaurant($model) || $this->switchesOffWithStockOnHand($model))) {
            $model->setAttribute('track_stock', true);
            $corrected = true;
        }

        return $corrected;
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

    private function belongsToKnownNonRestaurant(Model $model): bool
    {
        $storeId = $model->getAttribute('store_id');
        if (! $storeId) {
            return false;
        }

        $storeId = (string) $storeId;
        if (! array_key_exists($storeId, $this->storeTypes)) {
            $store = Store::find($storeId);
            $this->storeTypes[$storeId] = $store ? StoreTypes::normalize($store->store_type) : null;
        }

        return $this->storeTypes[$storeId] !== null && $this->storeTypes[$storeId] !== 'restaurant';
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
