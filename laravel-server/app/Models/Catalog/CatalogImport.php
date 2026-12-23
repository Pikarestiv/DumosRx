<?php

namespace App\Models\Catalog;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CatalogImport extends Model
{
    use HasUuids;

    protected $table = 'catalog_imports';

    protected $guarded = [];

    protected $casts = ['reverted_at' => 'datetime'];

    /** @return HasMany<CatalogImportRow, $this> */
    public function rows(): HasMany
    {
        return $this->hasMany(CatalogImportRow::class, 'import_id');
    }
}
