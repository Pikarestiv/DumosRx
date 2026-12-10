<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class OnlineOrderItem extends Model
{
    use HasFactory, HasUuids, SoftDeletes;

    protected $fillable = [
        'online_order_id', 'product_id', 'service_id', 'parent_line_id', 'quantity', 'unit_price', 'subtotal', 'synced_at',
    ];

    protected $casts = [
        'unit_price' => 'decimal:2',
        'subtotal' => 'decimal:2',
        'synced_at' => 'datetime',
    ];

    /**
     * @return BelongsTo<OnlineOrder, $this>
     */
    public function order(): BelongsTo
    {
        return $this->belongsTo(OnlineOrder::class, 'online_order_id');
    }

    /**
     * @return BelongsTo<Product, $this>
     */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /**
     * @return BelongsTo<Service, $this>
     */
    public function service(): BelongsTo
    {
        return $this->belongsTo(Service::class)->withTrashed();
    }

    /**
     * @return BelongsTo<OnlineOrderItem, $this>
     */
    public function parentLine(): BelongsTo
    {
        return $this->belongsTo(OnlineOrderItem::class, 'parent_line_id');
    }

    /**
     * @return HasMany<OnlineOrderItem, $this>
     */
    public function addonLines(): HasMany
    {
        return $this->hasMany(OnlineOrderItem::class, 'parent_line_id');
    }
}
