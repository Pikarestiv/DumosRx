<?php

namespace App\Services\Catalog;

class CatalogFingerprint
{
    public static function for(array $identity): string
    {
        $parts = [
            CatalogNormalizer::name($identity['name'] ?? null),
            CatalogNormalizer::name($identity['generic_name'] ?? null),
            CatalogNormalizer::strength($identity['strength'] ?? null),
            CatalogNormalizer::form($identity['dosage_form'] ?? null),
            CatalogNormalizer::packSize($identity['pack_size'] ?? null),
            CatalogNormalizer::barcode($identity['barcode'] ?? null) ?? '',
            CatalogNormalizer::name($identity['nafdac_number'] ?? null),
            CatalogNormalizer::name($identity['manufacturer'] ?? null),
        ];

        return hash('sha256', json_encode($parts, JSON_UNESCAPED_UNICODE));
    }
}
