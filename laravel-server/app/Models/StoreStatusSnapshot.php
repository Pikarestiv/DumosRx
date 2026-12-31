<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StoreStatusSnapshot extends Model
{
    protected $primaryKey = 'store_id';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $fillable = [
        'store_id', 'operating_status', 'sync_level', 'needs_rank', 'stuck_changes',
        'attention_devices', 'sales_30d_count', 'contact_at', 'last_sale_at', 'computed_at',
        'sales_30d_amount', 'products_count', 'stock_at_cost', 'plan_name', 'plan_state', 'plan_ends_at', 'plan_is_trial',
    ];

    protected $casts = [
        'needs_rank' => 'integer',
        'stuck_changes' => 'integer',
        'attention_devices' => 'integer',
        'sales_30d_count' => 'integer',
        'sales_30d_amount' => 'float',
        'products_count' => 'integer',
        'stock_at_cost' => 'float',
        'contact_at' => 'datetime',
        'last_sale_at' => 'datetime',
        'computed_at' => 'datetime',
        'plan_ends_at' => 'datetime',
        'plan_is_trial' => 'boolean',
    ];

    /** @return BelongsTo<Store, $this> */
    public function store(): BelongsTo
    {
        return $this->belongsTo(Store::class);
    }
}
