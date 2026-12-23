<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use InvalidArgumentException;

class CatalogMergeService
{
    /** @return array{0: array<string, mixed>, 1: list<string>} target and affected variant ids */
    public function families(string $absorbedId, string $survivorId): array
    {
        [$absorbed, $survivor] = $this->pair(CatalogProduct::class, $absorbedId, $survivorId);
        $variants = $absorbed->variants()->whereNull('merged_into_id')->orderBy('id')->get();
        $moved = $collapsed = [];

        foreach ($variants as $variant) {
            $key = CatalogIdentityKey::variant($survivor->identity_key, $variant->only(['pack_size', 'barcode', 'nafdac_number']) + ['split' => $variant->split_from_id]);
            $existing = CatalogVariant::where('identity_key', $key)->first();
            if ($existing !== null) {
                $into = CatalogSurvivor::variant($existing->id) ?? $existing;
                $collapsed[] = ['id' => $variant->id, 'into_id' => $into->id, 'previous_status' => $variant->status];
                $variant->update(['merged_into_id' => $into->id, 'status' => 'merged']);
            } else {
                $moved[] = ['id' => $variant->id, 'identity_key' => $variant->identity_key, 'new_identity_key' => $key];
                $variant->update(['catalog_product_id' => $survivor->id, 'identity_key' => $key]);
            }
        }
        $target = [
            'kind' => 'families', 'absorbed_id' => $absorbed->id, 'survivor_id' => $survivor->id,
            'previous_status' => $absorbed->status, 'moved' => $moved, 'collapsed' => $collapsed,
            'merged_into_moved' => $this->mergedInto(array_column($moved, 'id'), array_column($collapsed, 'id')),
        ];
        $absorbed->update(['merged_into_id' => $survivor->id, 'status' => 'merged']);

        return [$target, $variants->pluck('id')->all()];
    }

    /** @return array{0: array<string, mixed>, 1: list<string>} */
    public function variants(string $absorbedId, string $survivorId): array
    {
        [$absorbed, $survivor] = $this->pair(CatalogVariant::class, $absorbedId, $survivorId);
        if ($absorbed->catalog_product_id !== $survivor->catalog_product_id) {
            throw new InvalidArgumentException('Only variants of the same family can be merged.');
        }
        $target = ['kind' => 'variants', 'absorbed_id' => $absorbed->id, 'survivor_id' => $survivor->id, 'previous_status' => $absorbed->status];
        $absorbed->update(['merged_into_id' => $survivor->id, 'status' => 'merged']);

        return [$target, [$absorbed->id]];
    }

    /** @return list<string> variant ids whose observations must be rematched */
    public function undo(array $target): array
    {
        $model = $target['kind'] === 'families' ? CatalogProduct::class : CatalogVariant::class;
        $absorbed = $model::find($target['absorbed_id']);
        if ($absorbed === null || $absorbed->merged_into_id !== $target['survivor_id'] || ! $this->stillHolds($target, $absorbed)) {
            throw new InvalidArgumentException('The merge no longer holds; revert the later merge first.');
        }
        $absorbed->update(['merged_into_id' => null, 'status' => $target['previous_status']]);
        if ($target['kind'] === 'variants') {
            return [$target['survivor_id']];
        }

        foreach ($target['collapsed'] as $row) {
            CatalogVariant::find($row['id'])->update(['merged_into_id' => null, 'status' => $row['previous_status']]);
        }
        foreach ($target['moved'] as $row) {
            CatalogVariant::find($row['id'])->update(['catalog_product_id' => $absorbed->id, 'identity_key' => $row['identity_key']]);
        }

        return [...array_column($target['moved'], 'id'), ...array_column($target['collapsed'], 'into_id')];
    }

    private function stillHolds(array $target, CatalogProduct|CatalogVariant $absorbed): bool
    {
        if ($target['kind'] === 'variants') {
            $survivor = CatalogVariant::find($target['survivor_id']);

            return $survivor?->merged_into_id === null && $survivor->catalog_product_id === $absorbed->catalog_product_id;
        }
        $movedIds = array_column($target['moved'], 'id');
        $intoIds = array_column($target['collapsed'], 'into_id');
        $mergedAway = CatalogProduct::whereKey($target['survivor_id'])->whereNotNull('merged_into_id')->exists()
            || CatalogVariant::whereIn('id', $intoIds)->whereNotNull('merged_into_id')->exists()
            || $this->mergedInto($movedIds, [...array_column($target['collapsed'], 'id'), ...($target['merged_into_moved'] ?? [])]) !== [];
        if ($mergedAway) {
            return false;
        }
        $variants = CatalogVariant::whereIn('id', [...$movedIds, ...array_column($target['collapsed'], 'id')])->get()->keyBy('id');
        foreach ($target['moved'] as $row) {
            $variant = $variants->get($row['id']);
            if ($variant?->catalog_product_id !== $target['survivor_id'] || $variant->merged_into_id !== null || $variant->identity_key !== ($row['new_identity_key'] ?? null)) {
                return false;
            }
        }
        foreach ($target['collapsed'] as $row) {
            if ($variants->get($row['id'])?->merged_into_id !== $row['into_id']) {
                return false;
            }
        }

        return true;
    }

    /**
     * @param  list<string>  $ids
     * @param  list<string>  $except
     * @return list<string>
     */
    private function mergedInto(array $ids, array $except): array
    {
        return CatalogVariant::whereIn('merged_into_id', $ids)->whereNotIn('id', $except)->orderBy('id')->pluck('id')->all();
    }

    /**
     * @template T of CatalogProduct|CatalogVariant
     *
     * @param  class-string<T>  $model
     * @return array{0: T, 1: T}
     */
    private function pair(string $model, string $absorbedId, string $survivorId): array
    {
        if ($absorbedId === $survivorId) {
            throw new InvalidArgumentException('An entry cannot be merged into itself.');
        }
        $absorbed = $model::find($absorbedId);
        $survivor = $model::find($survivorId);
        foreach ([$absorbed, $survivor] as $entry) {
            if ($entry === null || $entry->merged_into_id !== null || $entry->status === 'archived') {
                throw new InvalidArgumentException('Merge entries must exist and be neither merged nor archived.');
            }
        }

        return [$absorbed, $survivor];
    }
}
