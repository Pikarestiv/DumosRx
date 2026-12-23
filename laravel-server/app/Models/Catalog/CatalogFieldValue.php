<?php

namespace App\Models\Catalog;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class CatalogFieldValue extends Model
{
    use HasUuids;

    protected $table = 'catalog_field_values';

    protected $guarded = [];

    public $timestamps = false;
}
