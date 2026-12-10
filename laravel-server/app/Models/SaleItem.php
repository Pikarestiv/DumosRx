<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * @property string|null $store_id
 */
class SaleItem extends Model
{
    use HasFactory, HasUuids, SoftDeletes;

    protected $fillable = [
        'sale_id', 'product_id', 'product_name', 'parent_line_id', 'stock_batch_id', 'quantity',
        'unit_price', 'list_price', 'discount_amount', 'total_price', 'cost_price',
    ];

    /**
     * @return BelongsTo<SaleItem, $this>
     */
    public function parentLine(): BelongsTo
    {
        return $this->belongsTo(SaleItem::class, 'parent_line_id');
    }

    /**
     * @return HasMany<SaleItem, $this>
     */
    public function addonLines(): HasMany
    {
        return $this->hasMany(SaleItem::class, 'parent_line_id');
    }
}
