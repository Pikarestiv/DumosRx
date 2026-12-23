<?php

namespace App\Models\Catalog;

use App\Services\Catalog\CatalogNormalizer;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CatalogProduct extends Model
{
    use HasUuids;

    protected $table = 'catalog_products';

    protected $attributes = ['status' => 'active', 'origin' => 'auto'];

    protected $guarded = [];

    protected static function booted(): void
    {
        static::saving(function (CatalogProduct $family) {
            $family->name_key = CatalogNormalizer::leadWord(($family->brand ?? '') !== '' ? $family->brand : $family->generic_name);
            $family->strength_key = mb_substr(CatalogNormalizer::strength($family->strength), 0, 100);
        });
    }

    /** @return HasMany<CatalogVariant, $this> */
    public function variants(): HasMany
    {
        return $this->hasMany(CatalogVariant::class, 'catalog_product_id');
    }
}
