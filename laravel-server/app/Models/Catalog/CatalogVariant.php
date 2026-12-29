<?php

namespace App\Models\Catalog;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CatalogVariant extends Model
{
    use HasUuids;

    protected $table = 'catalog_variants';

    protected $attributes = ['status' => 'active', 'origin' => 'auto'];

    protected $guarded = [];

    /** @return BelongsTo<CatalogProduct, $this> */
    public function family(): BelongsTo
    {
        return $this->belongsTo(CatalogProduct::class, 'catalog_product_id');
    }
}
