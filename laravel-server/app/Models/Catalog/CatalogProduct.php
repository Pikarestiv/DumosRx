<?php

namespace App\Models\Catalog;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CatalogProduct extends Model
{
    use HasUuids;

    protected $table = 'catalog_products';

    protected $attributes = ['status' => 'active', 'origin' => 'auto'];

    protected $guarded = [];

    public function variants(): HasMany
    {
        return $this->hasMany(CatalogVariant::class, 'catalog_product_id');
    }
}
