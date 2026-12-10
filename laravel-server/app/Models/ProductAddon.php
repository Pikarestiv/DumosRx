<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * @property string $id
 * @property string|null $store_id
 * @property string $parent_product_id
 * @property string $addon_product_id
 * @property numeric-string|null $price_override
 * @property int $sort_order
 * @property int $_version
 * @property bool $_synced
 * @property bool $_deleted
 */
class ProductAddon extends Model
{
    use HasFactory, HasUuids, SoftDeletes;

    protected $fillable = [
        'id',
        'store_id',
        'parent_product_id',
        'addon_product_id',
        'price_override',
        'sort_order',
        '_version',
        '_synced',
        '_synced_at',
        '_deleted',
    ];

    protected $casts = [
        'price_override' => 'decimal:2',
        'sort_order' => 'integer',
        '_version' => 'integer',
        '_synced' => 'boolean',
        '_synced_at' => 'datetime',
        '_deleted' => 'boolean',
    ];

    protected static function booted(): void
    {
        static::saved(function (ProductAddon $link) {
            $link->markParentStorefrontDirty();
        });

        static::deleted(function (ProductAddon $link) {
            $link->markParentStorefrontDirty();
        });
    }

    /**
     * @return BelongsTo<Product, $this>
     */
    public function parentProduct(): BelongsTo
    {
        return $this->belongsTo(Product::class, 'parent_product_id')->withTrashed();
    }

    /**
     * @return BelongsTo<Product, $this>
     */
    public function addonProduct(): BelongsTo
    {
        return $this->belongsTo(Product::class, 'addon_product_id')->withTrashed();
    }

    private function markParentStorefrontDirty(): void
    {
        $parent = Product::withTrashed()->find($this->parent_product_id, ['id', 'store_id', 'user_id']);
        $storeId = $parent->store_id ?? $this->store_id;
        if ($storeId) {
            Product::markStorefrontsDirty([$storeId], []);

            return;
        }
        if ($parent?->user_id) {
            Product::markStorefrontsDirty([], [$parent->user_id]);
        }
    }
}
