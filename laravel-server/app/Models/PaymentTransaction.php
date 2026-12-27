<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property string|null $user_id
 */
class PaymentTransaction extends Model
{
    use HasFactory, HasUuids;

    protected $fillable = [
        'subscription_id', 'provider', 'provider_reference',
        'amount', 'rebate_amount', 'rebate_reason', 'currency', 'status', 'metadata',
    ];

    protected $casts = [
        'metadata' => 'array',
        'amount' => 'decimal:2',
        'rebate_amount' => 'decimal:2',
    ];

    public static function formatNaira($amount): string
    {
        return '₦'.number_format((float) $amount, 0);
    }

    public static function formatRebate($amount): string
    {
        $kobo = (int) round((float) $amount * 100);

        return '₦'.number_format($kobo / 100, $kobo % 100 === 0 ? 0 : 2);
    }

    /** @return array<string, mixed> */
    public function toBillingHistoryRow(): array
    {
        return [
            'id' => $this->id,
            'date' => $this->created_at->format('M j, Y'),
            'created_at' => $this->created_at->toIso8601ZuluString(),
            'desc' => ($this->metadata['plan_name'] ?? 'Subscription').' Plan',
            'amount' => self::formatNaira($this->amount),
            'rebate' => $this->rebate_amount === null ? null : self::formatRebate($this->rebate_amount),
            'rebate_reason' => $this->rebate_amount === null ? null : $this->rebate_reason,
            'status' => ucfirst($this->status),
            'reference' => $this->provider_reference,
            'receipt_url' => $this->metadata['verification_data']['receipt_url'] ?? null,
        ];
    }

    /**
     * @return BelongsTo<Subscription, $this>
     */
    public function subscription(): BelongsTo
    {
        return $this->belongsTo(Subscription::class);
    }
}
