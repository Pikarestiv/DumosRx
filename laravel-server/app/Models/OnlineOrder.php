<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class OnlineOrder extends Model
{
    use HasFactory, HasUuids, SoftDeletes;

    protected $fillable = [
        'store_id', 'customer_name', 'customer_phone', 'customer_email', 'customer_address', 'fulfilment_method', 'ready_at', 'cancel_reason',
        'total_amount', 'payment_method', 'payment_status', 'order_status',
        'paystack_reference', 'synced_at',
    ];

    public const CLAIM_LEASE_SECONDS = 300;

    public const CLAIM_HOLD_LIMIT_SECONDS = 1800;

    public const ORPHAN_AFTER_MINUTES = 10;

    protected $hidden = ['claim_token', 'fulfilled_claim_token', 'fulfilment_snapshot'];

    protected $casts = [
        'total_amount' => 'decimal:2',
        'synced_at' => 'datetime',
        'ready_at' => 'datetime',
        'claimed_at' => 'datetime',
        'claim_expires_at' => 'datetime',
        'fulfilled_at' => 'datetime',
        'sale_recorded_at' => 'datetime',
        'recovered_at' => 'datetime',
        'orphan_notified_at' => 'datetime',
        'fulfilment_snapshot' => 'array',
    ];

    public function hasLiveClaim(): bool
    {
        return $this->claim_token !== null && $this->claim_expires_at !== null && ! $this->claim_expires_at->isPast();
    }

    public function holdEndsAt(): ?\Carbon\Carbon
    {
        return $this->claimed_at?->copy()->addSeconds(self::CLAIM_HOLD_LIMIT_SECONDS);
    }

    public function saleState(): string
    {
        if ($this->order_status !== 'fulfilled' || $this->fulfilled_at === null) {
            return 'none';
        }
        if ($this->sale_recorded_at !== null) {
            return 'recorded';
        }
        if ($this->fulfilled_at->gt(now()->subMinutes(self::ORPHAN_AFTER_MINUTES))) {
            return 'awaiting';
        }

        return 'orphaned';
    }

    public function clearClaim(): void
    {
        $this->forceFill([
            'claim_token' => null,
            'claimed_at' => null,
            'claim_expires_at' => null,
            'claimed_by_user_id' => null,
            'claimed_device_id' => null,
            'claimed_device_label' => null,
        ]);
    }

    /**
     * @return BelongsTo<Store, $this>
     */
    public function store(): BelongsTo
    {
        return $this->belongsTo(Store::class);
    }

    /**
     * @return HasMany<OnlineOrderItem, $this>
     */
    public function items(): HasMany
    {
        return $this->hasMany(OnlineOrderItem::class)->whereNull('service_id');
    }

    /**
     * @return HasMany<OnlineOrderItem, $this>
     */
    public function serviceItems(): HasMany
    {
        return $this->hasMany(OnlineOrderItem::class)->whereNotNull('service_id');
    }

    public function code(): string
    {
        return strtoupper(substr(str_replace('-', '', (string) $this->id), 0, 8));
    }
}
