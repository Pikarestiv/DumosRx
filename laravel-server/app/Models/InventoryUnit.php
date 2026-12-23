<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * One physical device during one stay in one store's stock (device-tracking design 4.2).
 * Stock state is derived from its stock_movements; identity_status is server-owned.
 *
 * @property string $id
 * @property string|null $store_id
 * @property string $product_id
 * @property string|null $stock_batch_id
 * @property string|null $imei_1
 * @property string|null $imei_2
 * @property string|null $serial_number
 * @property string|null $source_unit_id
 * @property string|null $identity_status
 * @property string|null $identity_conflict_id
 */
class InventoryUnit extends Model
{
    use HasUuids, SoftDeletes;

    public const SERVER_OWNED = ['identity_status', 'identity_conflict_id'];

    public const IMMUTABLE = ['store_id', 'product_id', 'stock_batch_id'];

    protected $fillable = [
        'id', 'store_id', 'product_id', 'stock_batch_id', 'imei_1', 'imei_2', 'serial_number',
        'source_unit_id', 'registered_via', 'registered_reference_id', 'registered_by', 'notes',
        '_version', '_synced', '_synced_at', '_deleted',
    ];

    protected $casts = [
        '_version' => 'integer',
        '_synced' => 'boolean',
        '_deleted' => 'boolean',
    ];

    /** @return BelongsTo<Store, $this> */
    public function store(): BelongsTo
    {
        return $this->belongsTo(Store::class);
    }

    /** @return BelongsTo<Product, $this> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }
}
