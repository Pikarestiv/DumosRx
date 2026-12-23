<?php

namespace App\Models\Catalog;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class CatalogImportRow extends Model
{
    use HasUuids;

    protected $table = 'catalog_import_rows';

    protected $guarded = [];

    public $timestamps = false;

    protected $casts = ['before' => 'array'];
}
