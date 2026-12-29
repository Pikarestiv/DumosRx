<?php

namespace App\Models\Catalog;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class CatalogDecision extends Model
{
    use HasUuids;

    protected $table = 'catalog_decisions';

    protected $guarded = [];

    protected $casts = ['target' => 'array', 'reverted_at' => 'datetime'];
}
