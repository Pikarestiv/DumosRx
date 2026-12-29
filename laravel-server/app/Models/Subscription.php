<?php

namespace App\Models;

use App\Services\Admin\StoreStatus\StoreStatusSnapshotWriter;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property string|null $user_id
 */
class Subscription extends Model
{
    use HasFactory, HasUuids;

    protected $fillable = [
        'user_id', 'plan_name', 'start_date', 'end_date', 'status', 'license_key', 'is_trial',
    ];

    protected $casts = [
        'start_date' => 'datetime',
        'end_date' => 'datetime',
        'is_trial' => 'boolean',
    ];

    public const SCHEDULED = 'scheduled';

    protected static function booted(): void
    {
        $refreshOwner = fn (Subscription $subscription) => StoreStatusSnapshotWriter::afterCommit(
            fn (StoreStatusSnapshotWriter $writer) => $subscription->user && $writer->refreshForOwner($subscription->user),
        );

        static::saved($refreshOwner);
        static::deleted($refreshOwner);
    }

    /** @param Builder<Subscription> $query */
    public function scopeInEffect(Builder $query): void
    {
        $query->whereIn('status', ['active', self::SCHEDULED])->where('start_date', '<=', now());
    }

    /** @param Builder<Subscription> $query */
    public function scopeNotYetStarted(Builder $query): void
    {
        $query->where('status', self::SCHEDULED)->where('start_date', '>', now());
    }

    /** @param Builder<Subscription> $query */
    public function scopeExcludingNotYetStarted(Builder $query): void
    {
        $query->where(fn (Builder $q) => $q->where('status', '!=', self::SCHEDULED)->orWhere('start_date', '<=', now()));
    }

    /** @param Builder<Subscription> $query */
    public function scopeActiveTrial(Builder $query): void
    {
        $query->where('status', 'active')->where('is_trial', true)->where('end_date', '>', now());
    }

    public function isNotYetStarted(): bool
    {
        return $this->status === self::SCHEDULED && $this->start_date->isFuture();
    }

    public static function activateDue(?string $userId = null): int
    {
        return static::query()
            ->where('status', self::SCHEDULED)
            ->where('start_date', '<=', now())
            ->when($userId, fn (Builder $q) => $q->where('user_id', $userId))
            ->update(['status' => 'active']);
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
