<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A second sale for one online order, refused at push (online-order design section 10). Server-only. */
class OnlineOrderDuplicateSale extends Model
{
    use HasUuids;

    protected $fillable = [
        'online_order_id', 'store_id', 'sale_id', 'device_id', 'device_label', 'app_version',
        'refused_ids', 'detected_at', 'repaired_at', 'repaired_by_user_id', 'repaired_device_id',
    ];

    protected $casts = [
        'refused_ids' => 'array',
        'detected_at' => 'datetime',
        'repaired_at' => 'datetime',
    ];

    /** @return BelongsTo<OnlineOrder, $this> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(OnlineOrder::class, 'online_order_id');
    }
}
