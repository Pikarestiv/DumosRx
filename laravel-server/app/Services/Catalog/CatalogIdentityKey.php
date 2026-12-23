<?php

namespace App\Services\Catalog;

class CatalogIdentityKey
{
    public static function family(array $fields): string
    {
        return self::hash([
            CatalogNormalizer::name($fields['brand'] ?? $fields['name'] ?? null),
            CatalogNormalizer::name($fields['generic_name'] ?? null),
            CatalogNormalizer::strength($fields['strength'] ?? null),
            CatalogNormalizer::form($fields['dosage_form'] ?? null),
        ]);
    }

    public static function variant(string $familyKey, array $fields): string
    {
        return self::hash([
            $familyKey,
            CatalogNormalizer::packSize($fields['pack_size'] ?? null),
            CatalogNormalizer::barcode($fields['barcode'] ?? null) ?? '',
            CatalogNormalizer::name($fields['nafdac_number'] ?? null),
        ]);
    }

    private static function hash(array $parts): string
    {
        return hash('sha256', json_encode($parts, JSON_UNESCAPED_UNICODE));
    }
}
