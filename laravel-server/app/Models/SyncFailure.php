<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Schema;

class SyncFailure extends Model
{
    use HasUuids;

    public $timestamps = false;

    protected $fillable = [
        'store_id', 'user_id', 'table_name', 'record_id', 'operation', 'reason', 'device_id', 'app_version', 'created_at',
    ];

    protected $casts = [
        'created_at' => 'datetime',
    ];

    public static function hasDeviceColumns(): bool
    {
        return once(fn () => Schema::hasColumn((new self)->getTable(), 'device_id'));
    }

    /**
     * @return BelongsTo<Store, $this>
     */
    public function store(): BelongsTo
    {
        return $this->belongsTo(Store::class);
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
