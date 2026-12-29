<?php

namespace App\Models\Catalog;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class CatalogAuditLog extends Model
{
    use HasUuids;

    public const UPDATED_AT = null;

    protected $table = 'catalog_audit_logs';

    protected $guarded = [];

    protected $casts = [
        'properties' => 'array',
    ];
}
