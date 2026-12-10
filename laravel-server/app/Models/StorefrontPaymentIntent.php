<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * "Payment reference R is reserved for cart C on store S."
 *
 * Created by StorefrontController::initializeCheckout() BEFORE the customer
 * is redirected to the provider, and consumed (exactly once) by
 * StorefrontController::checkout(). See the table's migration for why this
 * isn't a `payment_transactions` row.
 */
class StorefrontPaymentIntent extends Model
{
    use HasFactory, HasUuids;

    protected $fillable = [
        'store_id', 'reference', 'provider', 'amount', 'currency',
        'status', 'items', 'customer_email', 'online_order_id', 'consumed_at',
        'reconciliation_alerted_at',
    ];

    protected $casts = [
        'items' => 'array',
        'amount' => 'decimal:2',
        'consumed_at' => 'datetime',
        'reconciliation_alerted_at' => 'datetime',
    ];

    /**
     * An intent a confirmation may still consume: not yet spent on an order,
     * whether or not a webhook has already seen the money land.
     * See laravel-server/AGENTS.md for the full status lifecycle.
     */
    public const CLAIMABLE_STATUSES = ['pending', 'paid'];

    /**
     * @return BelongsTo<Store, $this>
     */
    public function store(): BelongsTo
    {
        return $this->belongsTo(Store::class);
    }

    public static function cartFingerprint(array $items): array
    {
        $map = [];
        foreach ($items as $item) {
            if (! empty($item['service_id'])) {
                $key = 'service:'.$item['service_id'];
                $map[$key] = ($map[$key] ?? 0) + (int) ($item['quantity'] ?? 0);

                continue;
            }

            $productId = (string) ($item['product_id'] ?? '');
            $qty = (int) ($item['quantity'] ?? 0);
            $parentProductId = isset($item['parent_product_id']) && $item['parent_product_id'] !== ''
                ? (string) $item['parent_product_id']
                : null;

            $key = $parentProductId !== null ? $parentProductId.'>'.$productId : $productId;
            $map[$key] = ($map[$key] ?? 0) + $qty;

            foreach ($item['addons'] ?? [] as $addon) {
                $addonProductId = (string) ($addon['product_id'] ?? '');
                if ($addonProductId === '') {
                    continue;
                }
                $addonKey = $productId.'>'.$addonProductId;
                $map[$addonKey] = ($map[$addonKey] ?? 0) + ((int) ($addon['per_unit_quantity'] ?? 0) * $qty);
            }
        }
        ksort($map);

        return $map;
    }
}
