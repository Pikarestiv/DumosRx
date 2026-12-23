<?php

namespace App\Models\Catalog;

use Illuminate\Database\Eloquent\Model;

class CatalogRefreshState extends Model
{
    protected $table = 'catalog_refresh_state';

    protected $guarded = [];

    public $incrementing = false;

    public $timestamps = false;

    protected $primaryKey = 'store_id';

    protected $keyType = 'string';

    protected $casts = ['watermark_at' => 'datetime', 'last_reconciled_at' => 'datetime'];
}
