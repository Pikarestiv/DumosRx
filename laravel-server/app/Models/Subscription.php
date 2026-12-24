<?php

namespace App\Models;

use App\Services\Admin\StoreStatus\StoreStatusSnapshotWriter;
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

    protected static function booted(): void
    {
        $refreshOwner = fn (Subscription $subscription) => StoreStatusSnapshotWriter::afterCommit(
            fn (StoreStatusSnapshotWriter $writer) => $subscription->user && $writer->refreshForOwner($subscription->user),
        );

        static::saved($refreshOwner);
        static::deleted($refreshOwner);
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
