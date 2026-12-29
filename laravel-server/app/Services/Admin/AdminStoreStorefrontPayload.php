<?php

namespace App\Services\Admin;

use App\Console\Commands\RebuildStorefrontIfDirty;
use App\Models\Store;
use App\Models\Storefront;
use App\Models\SystemConfig;
use App\Models\User;
use App\Services\Storefront\StorefrontBranchSlugs;
use App\Services\Storefront\StorefrontEntitlements;
use App\Support\StorefrontLocales;
use App\Support\StorefrontThemes;
use App\Support\StorefrontTransferDetails;

/** The storefront block of the admin store detail payload; fields in laravel-server/AGENTS.md, "Storefront plan entitlements". */
class AdminStoreStorefrontPayload
{
    private const ENTITLEMENT_KEYS = [
        'allowed_presets', 'custom_accent_colour', 'checkout_whatsapp', 'checkout_transfer_mobile_money',
        'services_on_storefront', 'visitor_language_switch', 'owner_self_edit_look', 'max_online_products',
    ];

    public function __construct(
        private StorefrontEntitlements $entitlements,
        private StorefrontBranchSlugs $branchSlugs,
    ) {}

    /** @return array<string, mixed> */
    public function forStore(Store $store, ?Storefront $storefront): array
    {
        $owner = User::find($store->user_id);
        $plan = $owner ? $this->entitlements->effectivePlan($owner) : 'free';
        $entitlements = $this->entitlements->forStore($store);

        return [
            'online_store_enabled' => (bool) $store->online_store_enabled,
            'opt_in_required' => $owner !== null && $this->entitlements->requiresOwnerOptIn($plan),
            'opted_in_at' => $storefront?->owner_opted_in_at?->toIso8601String(),
            'opted_in_by' => $storefront?->opted_in_by,
            'storefront_live' => (bool) $store->online_store_enabled && $entitlements['storefront_enabled'],
            'plan' => $plan,
            'entitlements' => array_intersect_key($entitlements, array_flip(self::ENTITLEMENT_KEYS)),
            'last_published_at' => SystemConfig::getVal(RebuildStorefrontIfDirty::LAST_PUBLISHED_AT_KEY),
            'store_slug' => $store->store_slug,
            'brand_slug' => $storefront?->slug,
            'branch_slug' => $this->branchSlugs->existing($store),
            'pending_rebuild' => $store->storefront_dirty_at !== null || $storefront?->style_dirty_at !== null,
            'dirty_since' => ($store->storefront_dirty_at ?? $storefront?->style_dirty_at)?->diffForHumans(),
            'theme' => $storefront->theme ?? StorefrontThemes::DEFAULT,
            'available_themes' => StorefrontThemes::IDS,
            'owner_style_enabled' => (bool) $storefront?->owner_style_enabled,
            'locale' => $storefront->locale ?? StorefrontLocales::DEFAULT,
            'enabled_locales' => $storefront->enabled_locales ?? [$storefront->locale ?? StorefrontLocales::DEFAULT],
            'accent' => $storefront?->accent,
            'tagline' => $storefront?->tagline,
            'whatsapp' => $storefront?->whatsapp,
            'pickup_minutes' => $storefront?->pickup_minutes,
            'payment_instructions' => $storefront?->payment_instructions,
            ...($storefront?->only(StorefrontTransferDetails::FIELDS) ?? array_fill_keys(StorefrontTransferDetails::FIELDS, null)),
            'delivery_available' => (bool) $storefront?->delivery_available,
            'delivery_note' => $storefront?->delivery_note,
            'pay_on_delivery' => (bool) $storefront?->pay_on_delivery,
            'show_services' => (bool) $storefront?->show_services,
            'opening_hours' => $storefront?->opening_hours,
            'logo_url' => $storefront->logo_url ?? $store->logo_url,
        ];
    }
}
