<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/** Server-only identity conflicts and sold-twice incidents (device-tracking design 4.2, 7.3, 6.11). */
class InventoryUnitConflict extends Model
{
    use HasUuids;

    public const TYPE_IDENTITY = 'identity';

    public const TYPE_SOLD_TWICE = 'sold_twice';

    protected $fillable = [
        'owner_user_id', 'type', 'kind', 'value', 'holder_unit_id', 'conflicting_unit_id', 'sale_ids',
        'detected_at', 'resolved_at', 'resolved_by_user_id', 'resolved_device_id', 'resolved_device_label',
        'resolution', 'note', 'override_snapshot', 'open_key',
    ];

    protected $casts = [
        'sale_ids' => 'array',
        'override_snapshot' => 'array',
        'detected_at' => 'datetime',
        'resolved_at' => 'datetime',
    ];
}
