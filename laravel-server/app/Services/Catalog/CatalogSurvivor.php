<?php

namespace App\Services\Catalog;

use App\Models\Catalog\CatalogProduct;
use App\Models\Catalog\CatalogVariant;

class CatalogSurvivor
{
    private const MAX_HOPS = 10;

    public static function variant(?string $id): ?CatalogVariant
    {
        return self::follow(CatalogVariant::class, $id);
    }

    public static function family(?string $id): ?CatalogProduct
    {
        return self::follow(CatalogProduct::class, $id);
    }

    /**
     * @template T of CatalogProduct|CatalogVariant
     *
     * @param  class-string<T>  $model
     * @return T|null
     */
    private static function follow(string $model, ?string $id)
    {
        for ($hop = 0; $id !== null && $hop < self::MAX_HOPS; $hop++) {
            $row = $model::find($id);
            if ($row === null || $row->merged_into_id === null) {
                return $row;
            }
            $id = $row->merged_into_id;
        }

        return null;
    }
}
