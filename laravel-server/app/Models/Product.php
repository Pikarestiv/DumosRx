<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Facades\DB;

/**
 * @property string|null $store_id
 * @property string|null $user_id
 * @property string|null $image_key
 */
class Product extends Model
{
    use HasFactory, HasUuids, SoftDeletes;

    protected $guarded = [];

    protected $attributes = [
        'show_online' => true,
    ];

    protected $casts = [
        'requires_prescription' => 'boolean',
        'is_controlled' => 'boolean',
        'is_active' => 'boolean',
        'show_online' => 'boolean',
        'track_stock' => 'boolean',
        'is_available' => 'boolean',
        'is_addon' => 'boolean',
        'selling_price' => 'decimal:2',
        'default_cost_price' => 'decimal:2',
        'markup_percentage' => 'decimal:2',
    ];

    /**
     * Product columns baked into the published storefront HTML (see
     * StorefrontProductResource and the storeProducts() filter).
     */
    private const STOREFRONT_PUBLISHED_FIELDS = [
        'name',
        'selling_price',
        'show_online',
        'is_controlled',
        'image_key',
        'strength',
        'is_available',
        'track_stock',
        'is_addon',
    ];

    /** Rationale: laravel-server/AGENTS.md, "What dirties a storefront" and "The stamp is always refreshed". */
    protected static function booted(): void
    {
        static::created(function (Product $product) {
            if ($product->show_online) {
                $product->markStorefrontDirty();
            }
        });

        static::updated(function (Product $product) {
            if ($product->wasChanged(self::STOREFRONT_PUBLISHED_FIELDS)) {
                $product->markStorefrontDirty();
            }
        });

        static::deleted(function (Product $product) {
            if ($product->show_online) {
                $product->markStorefrontDirty();
            }
        });
    }

    private function markStorefrontDirty(): void
    {
        if ($this->store_id) {
            self::markStorefrontsDirty([$this->store_id], []);
        } elseif ($this->user_id) {
            self::markStorefrontsDirty([], [$this->user_id]);
        }
    }

    /**
     * A store-less legacy row (predating the store_id backfill) belongs to whichever of its owner's stores
     * publishes it, so it dirties every publishing store of `$ownerIds`.
     *
     * @param  array<int, string>  $storeIds
     * @param  array<int, string>  $ownerIds
     */
    public static function markStorefrontsDirty(array $storeIds, array $ownerIds): void
    {
        if ($storeIds === [] && $ownerIds === []) {
            return;
        }

        DB::table('stores')
            ->where('online_store_enabled', true)
            ->where(fn ($q) => $q->whereIn('id', $storeIds)->orWhereIn('user_id', $ownerIds))
            ->update(['storefront_dirty_at' => now()]);
    }

    public function isPriceOnRequest(): bool
    {
        return ! is_numeric($this->selling_price) || (float) $this->selling_price <= 0;
    }

    /**
     * @return BelongsTo<Category, $this>
     */
    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    /**
     * @return HasMany<StockBatch, $this>
     */
    public function stockBatches(): HasMany
    {
        return $this->hasMany(StockBatch::class);
    }

    /**
     * @return HasMany<ProductAddon, $this>
     */
    public function addonLinks(): HasMany
    {
        return $this->hasMany(ProductAddon::class, 'parent_product_id')->orderBy('sort_order');
    }

    /**
     * @return HasMany<ProductAddon, $this>
     */
    public function parentAddonLinks(): HasMany
    {
        return $this->hasMany(ProductAddon::class, 'addon_product_id');
    }

    /**
     * @param  Builder<Product>  $query
     * @return Builder<Product>
     */
    public function scopeInStockFirstAt(Builder $query, string $storeId): Builder
    {
        $hasStock = DB::table('stock_batches')
            ->selectRaw('CASE WHEN COALESCE(SUM(quantity), 0) > 0 THEN 1 ELSE 0 END')
            ->whereColumn('stock_batches.product_id', 'products.id')
            ->where(fn ($q) => $q->where('stock_batches.store_id', $storeId)->orWhereNull('stock_batches.store_id'));

        return $query->orderByRaw(
            'CASE WHEN products.track_stock = 0 THEN 1 ELSE ('.$hasStock->toSql().') END DESC',
            $hasStock->getBindings(),
        );
    }

    /**
     * @param  Builder<Product>  $query
     * @return Builder<Product>
     */
    public function scopeWithStockAt(Builder $query, string $storeId): Builder
    {
        if (empty($query->getQuery()->columns)) {
            $query->select('products.*');
        }

        return $query->addSelect([
            'stock_quantity' => DB::table('stock_batches')
                ->selectRaw('COALESCE(SUM(quantity), 0)')
                ->whereColumn('stock_batches.product_id', 'products.id')
                ->where(fn ($q) => $q->where('stock_batches.store_id', $storeId)->orWhereNull('stock_batches.store_id')),
        ]);
    }
}
