<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * @property string|null $theme
 * @property string|null $locale
 * @property array<int, string>|null $enabled_locales
 * @property string|null $logo_url
 * @property string|null $applied_plan
 * @property \Illuminate\Support\Carbon|null $owner_opted_in_at
 * @property string|null $opted_in_by owner, admin or plan_change
 * @property string|null $transfer_bank_name
 * @property string|null $transfer_account_number
 * @property string|null $transfer_account_name
 * @property string|null $transfer_note
 */
class Storefront extends Model
{
    use HasFactory;
    use SoftDeletes;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'user_id',
        'slug',
        'name',
        'headline',
        'about',
        'theme',
        'locale',
        'owner_style_enabled',
        'enabled_locales',
        'accent',
        'tagline',
        'whatsapp',
        'pickup_minutes',
        'payment_instructions',
        'transfer_bank_name',
        'transfer_account_number',
        'transfer_account_name',
        'transfer_note',
        'delivery_available',
        'delivery_note',
        'pay_on_delivery',
        'show_services',
        'opening_hours',
        'primary_store_id',
        'logo_url',
        'banner_url',
        'social_links',
        'is_active',
        'style_dirty_at',
        'applied_plan',
    ];

    protected $casts = [
        'social_links' => 'array',
        'opening_hours' => 'array',
        'enabled_locales' => 'array',
        'pickup_minutes' => 'integer',
        'is_active' => 'boolean',
        'owner_style_enabled' => 'boolean',
        'delivery_available' => 'boolean',
        'pay_on_delivery' => 'boolean',
        'show_services' => 'boolean',
        'style_dirty_at' => 'datetime',
        'owner_opted_in_at' => 'datetime',
    ];

    protected static function boot()
    {
        parent::boot();

        static::creating(function ($model) {
            if (empty($model->id)) {
                $model->id = (string) Str::uuid();
            }
            if (! empty($model->slug)) {
                $model->slug = Str::slug($model->slug);
            }
        });

        static::updating(function ($model) {
            if ($model->isDirty('slug') && ! empty($model->slug)) {
                $model->slug = Str::slug($model->slug);
            }
        });
    }

    public static function hasTransferColumns(): bool
    {
        return once(fn () => Schema::hasColumn((new self)->getTable(), 'transfer_bank_name'));
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /**
     * @return BelongsTo<Store, $this>
     */
    public function primaryStore(): BelongsTo
    {
        return $this->belongsTo(Store::class, 'primary_store_id');
    }

    /**
     * @return HasMany<Store, $this>
     */
    public function stores(): HasMany
    {
        return $this->hasMany(Store::class, 'user_id', 'user_id');
    }

    public function branches(): HasMany
    {
        return $this->stores()->where('online_store_enabled', true);
    }

    public static function clearStyleDirty(?\DateTimeInterface $cutoff = null): int
    {
        return static::query()
            ->whereNotNull('style_dirty_at')
            ->when($cutoff, fn ($q) => $q->where('style_dirty_at', '<=', $cutoff))
            ->update(['style_dirty_at' => null]);
    }
}
