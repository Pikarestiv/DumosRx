<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogDecision;
use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;
use InvalidArgumentException;

class CatalogOverrideService
{
    private const STATUS = 'status';

    /** @return array{owner_type: string, owner_id: string, field: string, value: string, previous_value: ?string, previous_column: ?string} */
    public function override(string $ownerType, string $ownerId, string $field, string $value): array
    {
        if (! in_array($field, $this->fields($ownerType), true)) {
            throw new InvalidArgumentException("Field {$field} cannot be overridden on a {$ownerType}.");
        }
        $owner = $this->owner($ownerType, $ownerId);
        $target = [
            'owner_type' => $ownerType, 'owner_id' => $ownerId, 'field' => $field, 'value' => $value,
            'previous_value' => $this->youValues($ownerType, $ownerId, $field)->value('value'),
            'previous_column' => $owner->{$field},
        ];
        $this->pin($ownerType, $owner, $field, $value, $value);

        return $target;
    }

    /** @return array{owner_type: string, owner_id: string, field: string, value: string, previous_value: null, previous_column: string} */
    public function archive(string $ownerType, string $ownerId): array
    {
        $this->fields($ownerType);
        $owner = $this->owner($ownerType, $ownerId);
        if ($owner->status === 'archived') {
            throw new InvalidArgumentException('Catalog entry is already archived.');
        }
        $target = [
            'owner_type' => $ownerType, 'owner_id' => $ownerId, 'field' => self::STATUS, 'value' => 'archived',
            'previous_value' => null, 'previous_column' => $owner->status,
        ];
        $owner->status = 'archived';
        $owner->save();

        return $target;
    }

    public function undo(CatalogDecision $decision): void
    {
        $target = $decision->target;
        $latest = CatalogDecision::whereNull('reverted_at')->where('type', 'override')
            ->where('target->owner_id', $target['owner_id'])->where('target->field', $target['field'])
            ->orderByDesc('created_at')->orderByDesc('id')->value('id');
        if ($latest !== $decision->id) {
            throw new InvalidArgumentException('Revert the later override of this field first.');
        }
        $owner = $this->owner($target['owner_type'], $target['owner_id'], true);
        if ($target['field'] === self::STATUS) {
            $owner->status = $target['previous_column'];
            $owner->save();

            return;
        }
        $this->pin($target['owner_type'], $owner, $target['field'], $target['previous_value'], $target['previous_column']);
    }

    /** @return list<string> */
    public function variantIds(string $ownerType, string $ownerId): array
    {
        return $ownerType === 'family'
            ? CatalogVariant::where('catalog_product_id', $ownerId)->whereNull('merged_into_id')->pluck('id')->all()
            : [$ownerId];
    }

    /** @return list<string> */
    private function fields(string $ownerType): array
    {
        return match ($ownerType) {
            'family' => ['brand', 'generic_name', 'strength', 'dosage_form', 'category', 'manufacturer'],
            'variant' => ['pack_size', 'barcode', 'nafdac_number'],
            default => throw new InvalidArgumentException("Unknown catalog owner type {$ownerType}."),
        };
    }

    private function owner(string $ownerType, string $ownerId, bool $allowMerged = false): CatalogProduct|CatalogVariant
    {
        $owner = $ownerType === 'family' ? CatalogProduct::find($ownerId) : CatalogVariant::find($ownerId);
        if ($owner === null || (! $allowMerged && $owner->merged_into_id !== null)) {
            throw new InvalidArgumentException('Catalog entry not found or already merged.');
        }

        return $owner;
    }

    private function youValues(string $ownerType, string $ownerId, string $field)
    {
        return CatalogFieldValue::where([
            'owner_type' => $ownerType === 'family' ? 'product' : 'variant', 'owner_id' => $ownerId, 'field' => $field, 'source' => 'You',
        ]);
    }

    private function pin(string $ownerType, CatalogProduct|CatalogVariant $owner, string $field, ?string $youValue, ?string $column): void
    {
        $this->youValues($ownerType, $owner->id, $field)->delete();
        if ($youValue !== null) {
            CatalogFieldValue::create([
                'owner_type' => $ownerType === 'family' ? 'product' : 'variant', 'owner_id' => $owner->id,
                'field' => $field, 'value' => $youValue, 'source' => 'You',
            ]);
        }
        $owner->{$field} = $column;
        $owner->save();
    }
}
