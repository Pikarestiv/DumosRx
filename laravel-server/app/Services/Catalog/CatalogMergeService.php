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
                $moved[] = ['id' => $variant->id, 'identity_key' => $variant->identity_key];
                $variant->update(['catalog_product_id' => $survivor->id, 'identity_key' => $key]);
            }
        }
        $target = [
            'kind' => 'families', 'absorbed_id' => $absorbed->id, 'survivor_id' => $survivor->id,
            'previous_status' => $absorbed->status, 'moved' => $moved, 'collapsed' => $collapsed,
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
        if ($absorbed === null || $absorbed->merged_into_id !== $target['survivor_id']) {
            throw new InvalidArgumentException('The merge no longer holds and cannot be undone.');
        }
        $absorbed->update(['merged_into_id' => null, 'status' => $target['previous_status']]);
        if ($target['kind'] === 'variants') {
            return [$target['survivor_id']];
        }

        foreach ($target['collapsed'] as $row) {
            CatalogVariant::whereKey($row['id'])->first()?->update(['merged_into_id' => null, 'status' => $row['previous_status']]);
        }
        foreach ($target['moved'] as $row) {
            CatalogVariant::whereKey($row['id'])->first()?->update(['catalog_product_id' => $absorbed->id, 'identity_key' => $row['identity_key']]);
        }

        return [...array_column($target['moved'], 'id'), ...array_column($target['collapsed'], 'into_id')];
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
