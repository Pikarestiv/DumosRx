<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogFieldValue;
use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;

class CatalogEntryBuilder
{
    public const PROVENANCE = 'Store scan';

    public function __construct(private readonly CatalogDecisionApplier $decisions) {}

    public static function familyFields(array $observation): array
    {
        return [
            'brand' => $observation['name'] ?? null,
            'generic_name' => $observation['generic_name'] ?? null,
            'strength' => $observation['strength'] ?? null,
            'dosage_form' => $observation['dosage_form'] ?? null,
        ];
    }

    public function family(array $observation, string $familyKey): CatalogProduct
    {
        $fields = [...self::familyFields($observation), 'manufacturer' => $observation['manufacturer'] ?? null];
        $family = CatalogProduct::firstOrCreate(['identity_key' => $familyKey], [...$fields, 'origin' => 'auto']);
        if ($family->wasRecentlyCreated) {
            $this->storeValues('product', $family->id, $fields);
        }

        return $family->merged_into_id === null ? $family : (CatalogSurvivor::family($family->id) ?? $family);
    }

    public function variant(CatalogProduct $family, array $observation, ?string $splitFrom = null): CatalogVariant
    {
        $fields = [
            'pack_size' => $observation['pack_size'] ?? null,
            'barcode' => $observation['barcode'] ?? null,
            'nafdac_number' => $observation['nafdac_number'] ?? null,
        ];
        $variant = CatalogVariant::firstOrCreate(
            ['identity_key' => CatalogIdentityKey::variant($family->identity_key, $fields + ['split' => $splitFrom])],
            [...$fields, 'catalog_product_id' => $family->id, 'origin' => 'auto', 'split_from_id' => $splitFrom],
        );
        if ($variant->wasRecentlyCreated) {
            $this->storeValues('variant', $variant->id, $fields);
        }

        return $variant->merged_into_id === null ? $variant : (CatalogSurvivor::variant($variant->id) ?? $variant);
    }

    public function activate(CatalogProduct|CatalogVariant $entry): void
    {
        if ($entry->status === 'archived' && $entry->origin === 'auto' && ! $this->decisions->archivedByDecision($entry->id)) {
            $entry->update(['status' => 'active']);
        }
    }

    private function storeValues(string $ownerType, string $ownerId, array $fields): void
    {
        foreach ($fields as $field => $value) {
            if (trim((string) $value) !== '') {
                CatalogFieldValue::create([
                    'owner_type' => $ownerType, 'owner_id' => $ownerId, 'field' => $field,
                    'value' => $value, 'source' => 'Store', 'source_ref' => self::PROVENANCE,
                ]);
            }
        }
    }
}
