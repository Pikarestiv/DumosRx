<?php

namespace App\Models;

use App\Casts\JsonList;
use App\Support\ReservedStoreSlugs;
use App\Services\Admin\StoreStatus\StoreStatusSnapshotWriter;
use App\Support\StoreTimezones;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class Store extends Model
{
    use HasFactory;
    use SoftDeletes;

    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'user_id',
        'name',
        'store_slug',
        'store_type',
        'address',
        'phone',
        'email',
        'currency',
        'vat_percentage',
        'pcn_license',
        'registration_number',
        'tax_number',
        'logo_url',
        'receipt_header',
        'receipt_footer',
        'receipt_tagline',
        'show_logo_on_receipt',
        'receipt_logo_position',
        'show_contact_on_receipt',
        'show_phone_on_receipt',
        'show_address_on_receipt',
        'show_barcode_on_receipt',
        'hide_powered_by',
        'low_stock_warning',
        'expiry_warning',
        'expiry_warning_days',
        'location',
        'device_id',
        'auto_sync_enabled',
        'auto_sync_interval',
        'last_sync_at',
        '_version',
        '_synced_at',
        'status',
        'suspension_reason',
        'is_demo',
        'show_retail_suggestions',
        'require_payment_account',
        'enabled_payment_methods',
        'online_store_enabled',
        'custom_units',
        'require_sale_notes',
        'display_stock_levels',
        'pos_show_product_images',
        'uppercase_display_enabled',
        'reseller_commission_percentage',
        'loyalty_points_per_currency',
        'loyalty_defaults_seeded_at',
        'permission_groups_seeded_at',
        'staff_can_request_transfers',
        'markup_sales_enabled',
        'allow_sale_without_stock',
        'timezone',
        'paystack_subaccount_code',
        'paystack_subaccount_country',
        'paystack_bank_code',
        'paystack_account_number_last4',
    ];

    protected $hidden = ['demo_access_key', 'demo_slug'];

    protected $casts = [
        'enabled_payment_methods' => JsonList::class,
        'custom_units' => JsonList::class,
        'require_payment_account' => 'boolean',
        'online_store_enabled' => 'boolean',
        'is_demo' => 'boolean',
        'require_sale_notes' => 'boolean',
        'display_stock_levels' => 'boolean',
        'pos_show_product_images' => 'boolean',
        'uppercase_display_enabled' => 'boolean',
        'staff_can_request_transfers' => 'boolean',
        'markup_sales_enabled' => 'boolean',
        'allow_sale_without_stock' => 'boolean',
        'last_sync_at' => 'datetime',
        'last_sync_run_started_at' => 'datetime',
        '_synced_at' => 'datetime',
        'loyalty_defaults_seeded_at' => 'datetime',
        'permission_groups_seeded_at' => 'datetime',
        'store_slug_changed_at' => 'datetime',
        'storefront_dirty_at' => 'datetime',
        'paystack_fee_dirty_at' => 'datetime',
        'deleted_at' => 'datetime',
    ];

    /**
     * Store columns the public storefront page actually renders (see
     * web/app/s/[store_slug]/page.tsx). Changing any of them makes the
     * published static page wrong until the next rebuild, so each one dirties
     * the storefront.
     */
    private const STOREFRONT_PUBLISHED_FIELDS = [
        'online_store_enabled',
        'store_slug',
        'name',
        'logo_url',
        'phone',
        'email',
        'address',
        'location',
    ];

    protected static function boot()
    {
        parent::boot();
        static::creating(function ($model) {
            if (empty($model->id)) {
                $model->id = (string) Str::uuid();
            }
            if (blank($model->timezone)) {
                $model->timezone = StoreTimezones::forCurrency($model->currency);
            }
        });
        static::created(fn (Store $store) => StoreStatusSnapshotWriter::refreshLater($store->id));
        static::restored(fn (Store $store) => StoreStatusSnapshotWriter::refreshLater($store->id));
        static::updated(function (Store $store) {
            if ($store->wasChanged(['status', 'is_demo'])) {
                StoreStatusSnapshotWriter::refreshLater($store->id);
            }
        });

        // Slug-change cooldown: once every 6 months, otherwise contact
        // support. The client's Settings UI already disables the field
        // during the cooldown window using the same store_slug_changed_at
        // this stamps - this is the server-side backstop against a stale
        // UI or a direct API call. Reverts just the slug attribute (not
        // the whole save) so any other legitimate field changes bundled in
        // the same request/sync push still go through normally. The
        // first-ever slug set (no prior value) is never restricted.
        static::saving(function ($model) {
            if (! $model->isDirty('store_slug')) {
                return;
            }

            $previousSlug = $model->getOriginal('store_slug');

            // Format backstop for the same reason the cooldown below is one:
            // the client slugifies via checkSlug() before writing, but the
            // real write arrives through the sync engine's `stores` push,
            // which has no store_slug rule at all. An unslugified value here
            // becomes a static-export output path in web/out/s/.
            if (! empty($model->store_slug)) {
                $normalized = Str::limit(Str::slug((string) $model->store_slug), 100, '');

                if ($normalized === '' || ($normalized !== $previousSlug && ReservedStoreSlugs::isReserved($normalized))) {
                    $model->store_slug = $previousSlug;

                    return;
                }

                $model->store_slug = $normalized;

                if ($normalized === $previousSlug) {
                    return;
                }
            }

            $isFirstTimeSet = empty($previousSlug);
            $lastChanged = $model->getOriginal('store_slug_changed_at');

            // Compared via addMonths/lt rather than diffInMonths() < 6:
            // Carbon 3's diffInMonths() returns a SIGNED value ($other -
            // $this), so now()->diffInMonths($past) is negative and
            // "< 6" was always true - permanently locking every slug
            // after the first change instead of unlocking it after 6
            // months. This form has no sign ambiguity and mirrors the
            // client-side check (store-profile-section.tsx's
            // isAfter(addMonths(changed, 6), now)) exactly.
            if (
                ! $isFirstTimeSet
                && $lastChanged
                && now()->lt(\Carbon\Carbon::parse($lastChanged)->addMonths(6))
            ) {
                $model->store_slug = $previousSlug;

                return;
            }

            if (! $isFirstTimeSet) {
                $model->store_slug_changed_at = now();
            }
        });

        // Debounced storefront rebuild trigger: stamps a dirty flag rather
        // than firing GitHub's repository_dispatch API directly from here,
        // so three toggles in two minutes (on/off/on) queue one rebuild via
        // the scheduled command (RebuildStorefrontIfDirty) instead of
        // three. A raw DB write (not another ->save()) avoids re-firing
        // these same boot events.
        static::saved(function ($model) {
            $becameSuspended = $model->wasChanged('status') && $model->isSuspended();

            if ($model->wasChanged(self::STOREFRONT_PUBLISHED_FIELDS) || $becameSuspended) {
                DB::table('stores')->where('id', $model->id)->update([
                    'storefront_dirty_at' => now(),
                ]);
            }
        });
    }

    public const STATUS_SUSPENDED = 'Suspended';

    public const STATUS_ACTIVE = 'Active';

    /**
     * The single definition of "this store is suspended". Deliberately
     * casing-insensitive; see laravel-server/AGENTS.md ("stores.status
     * casing") for why the stored value is capitalised but never compared
     * with ===.
     */
    public function isSuspended(): bool
    {
        return strcasecmp((string) $this->status, self::STATUS_SUSPENDED) === 0;
    }

    /**
     * The query-builder counterpart of isSuspended(). LOWER() rather than a
     * plain `!=` because MySQL's default collation is case-insensitive while
     * SQLite's (the test suite's engine) is not, so a bare comparison gives
     * two different answers in test and in production.
     */
    public function scopeNotSuspended($query)
    {
        return $query->whereRaw('LOWER(COALESCE(status, ?)) != ?', ['', strtolower(self::STATUS_SUSPENDED)]);
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return HasOne<StoreStatusSnapshot, $this> */
    public function statusSnapshot(): HasOne
    {
        return $this->hasOne(StoreStatusSnapshot::class);
    }

    /** Scoped by sales.store_id (populated by the client's sync engine on
     * every push, and by SyncController::pull's own scoping; see its
     * 'sales' => $query->whereIn('store_id', $storeIds) case), NOT by
     * reconstructing store membership through cashier_id/users.store_id.
     * That reconstruction misses a store owner's own sales entirely,
     * since an owner's own User row never gets store_id set to their own
     * store (only hired staff do; see StaffController::store). A store
     * owner ringing up their own sales showed zero revenue through the
     * old version of this relation.
     *
     * Caveat: sales synced before the store_id column existed
     * (2026-08-14, see add_store_id_to_domain_tables migration) may still
     * have store_id null on rows that haven't been touched since. Admin
     * reporting that needs to be correct across that boundary (see
     * AdminService::getStores()) falls back to the legacy cashier-based
     * match for those rows rather than relying on this relation alone.
     *
     * @return HasMany<Sale, $this>
     */
    public function sales(): HasMany
    {
        return $this->hasMany(Sale::class);
    }

    /**
     * [start, end] Carbon instants (in UTC, since created_at columns are
     * stored/compared in UTC) spanning the store's own local calendar day
     * for $date (default: today in the store's timezone), not the server's
     * UTC calendar day. Callers bucketing sales/activity "by day" should
     * use this instead of whereDate('created_at', ...), which compares
     * against the UTC date of a UTC-stored timestamp regardless of where
     * the store actually is.
     */
    public function localDayRangeUtc(?string $date = null): array
    {
        $tz = $this->timezone ?: 'UTC';
        $day = $date
            ? \Illuminate\Support\Carbon::parse($date, $tz)
            : \Illuminate\Support\Carbon::now($tz);

        return [
            $day->copy()->startOfDay()->utc(),
            $day->copy()->endOfDay()->utc(),
        ];
    }
}
