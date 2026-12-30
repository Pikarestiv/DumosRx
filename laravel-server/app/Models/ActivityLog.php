<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ActivityLog extends Model
{
    use HasFactory;

    protected $fillable = [
        'user_id',
        'store_id',
        'action',
        'description',
        'ip_address',
        'user_agent',
        'properties', // JSON column for extra data
        'table_name',
        'record_id',
        'details',
        'correlation_id',
        'occurrence_count',
        'last_occurred_at',
        '_version',
    ];

    public const ADMIN_ONLY_ACTIONS = [
        'ADMIN_IMPERSONATION', 'ADMIN_IMPERSONATION_END', 'ACCOUNT_SUSPENSION', 'ACCOUNT_UNSUSPENSION',
        'ADMIN_ONBOARDING_LINK_ISSUED', 'ADMIN_ONBOARDING_LINK_USED', 'ADMIN_DEMO_LINK_ISSUED', 'ADMIN_DEMO_LINK_USED',
        'ADMIN_DEMO_SLUG_CHANGED', 'ADMIN_DEMO_SLUG_VIEWED',
        'TILL_RELINK_CODE_ISSUED_BY_ADMIN', 'ADMIN_SYNC_DEVICE_FORGOTTEN',
    ];

    protected $casts = [
        'properties' => 'array',
    ];

    public function toStoreActivityRow(): array
    {
        return [
            ...$this->only(['id', 'action', 'description', 'table_name', 'record_id', 'details', 'properties', 'user_id', 'store_id', 'created_at']),
            'user' => $this->user ? [
                'first_name' => $this->user->first_name,
                'last_name' => $this->user->last_name,
                'name' => trim("{$this->user->first_name} {$this->user->last_name}"),
            ] : null,
        ];
    }

    public function scopeWithoutAdminOnlyActions($query)
    {
        return $query->where(fn ($q) => $q->whereNull('action')->orWhereNotIn('action', self::ADMIN_ONLY_ACTIONS));
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * Super-admin actions are privileged operational detail — role changes,
     * subscription overrides, migrations, device commands — not peer
     * accountability. Every read path that an operator below super_admin can
     * reach must apply this, or it becomes the way around the others.
     * Fails closed for an unauthenticated caller.
     */
    public function scopeVisibleToCurrentOperator($query)
    {
        $viewer = \Illuminate\Support\Facades\Auth::user();

        if ($viewer && $viewer->hasRole('super_admin')) {
            return $query;
        }

        // Matches User::hasRole(): a super admin identified only by role_id
        // would otherwise leak through the flat-column check.
        return $query->whereDoesntHave('user', function ($uq) {
            $uq->where('role', 'super_admin')
                ->orWhereHas('userRole', fn ($rq) => $rq->where('slug', 'super_admin'));
        });
    }
}
