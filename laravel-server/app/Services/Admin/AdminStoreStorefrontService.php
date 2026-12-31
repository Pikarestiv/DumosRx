<?php

namespace App\Services\Admin;

use App\Exceptions\StoreActionBlockedException;
use App\Models\ActivityLog;
use App\Models\Store;
use App\Models\Storefront;
use App\Models\User;
use App\Services\Storefront\StorefrontBranchSlugs;
use App\Services\Storefront\StorefrontCatalogService;
use App\Services\Storefront\StorefrontEntitlements;
use App\Services\Storefront\StorefrontListingTrimmer;
use App\Services\Storefront\StorefrontOptInService;
use App\Services\Storefront\StorefrontStyleService;
use App\Support\ReservedStoreSlugs;
use App\Support\SyncRowStamp;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Publishes or unpublishes a store's public storefront on the owner's behalf,
 * and sets the slug that storefront resolves at. Its own service rather than
 * another method on AdminStoreService, which is already past the repo's
 * 350-line rule - same reason AdminStoreReferrerService and
 * AdminUserDeviceService were split out. See web/AGENTS.md, "Store Details:
 * bounded lists, the storefront switch, separators", for why setting this flag
 * is not the last word on whether a storefront is reachable, and why an admin
 * write to store_slug has to refuse rather than normalise.
 */
class AdminStoreStorefrontService
{
    private const MAX_SLUG_LENGTH = 100;

    public function __construct(
        private StorefrontCatalogService $catalogService,
        private StorefrontStyleService $styleService,
        private StorefrontBranchSlugs $branchSlugs,
        private StorefrontListingTrimmer $trimmer,
        private StorefrontEntitlements $entitlements,
        private StorefrontOptInService $optIns,
    ) {}

    /**
     * Super-admin-only for now; see web/AGENTS.md "Storefront themes".
     */
    public function setTheme(string $id, string $theme): Storefront
    {
        return DB::transaction(function () use ($id, $theme) {
            $store = Store::findOrFail($id);

            if (blank($store->store_slug) && ! Storefront::where('user_id', $store->user_id)->exists()) {
                throw new StoreActionBlockedException(
                    'This store has no storefront address yet, so there is no storefront to theme. Set the address first.',
                );
            }

            $storefront = $this->catalogService->storefrontForStore($store);
            $previous = $storefront->theme;

            if ($previous === $theme) {
                return $storefront;
            }

            $storefront->update(['theme' => $theme, 'style_dirty_at' => now()]);

            ActivityLog::create([
                'user_id' => Auth::id(),
                'action' => 'STOREFRONT_THEME_CHANGED',
                'description' => "Changed the storefront theme for store: {$store->name} ({$store->id}) from '{$previous}' to '{$theme}'",
            ]);

            return $storefront->refresh();
        });
    }

    /**
     * @param  array<string, mixed>  $settings  theme, accent, tagline, whatsapp, pickup_minutes, opening_hours, locale, enabled_locales (any subset)
     */
    public function updateSettings(string $id, array $settings): Storefront
    {
        return DB::transaction(function () use ($id, $settings) {
            $store = Store::findOrFail($id);

            if (blank($store->store_slug) && ! Storefront::where('user_id', $store->user_id)->exists()) {
                throw new StoreActionBlockedException(
                    'This store has no storefront address yet, so there are no storefront settings to save. Set the address first.',
                );
            }

            if (isset($settings['theme'])) {
                $this->setTheme($id, $settings['theme']);
            }

            return $this->styleService->apply(
                $this->catalogService->storefrontForStore($store),
                Arr::except($settings, 'theme'),
                " for store: {$store->name} ({$store->id})",
                queueAutomaticRebuild: false,
            );
        });
    }

    public function setEnabled(string $id, bool $enabled, ?string $requestedSlug = null): Store
    {
        return DB::transaction(function () use ($id, $enabled, $requestedSlug) {
            $store = Store::findOrFail($id);
            $wasEnabled = (bool) $store->online_store_enabled;
            $slugChangedFrom = null;

            if ($requestedSlug !== null) {
                $slugChangedFrom = $this->applySlug($store, $requestedSlug);
            }

            if ($enabled && blank($store->store_slug) && ! $this->isBranchOfAddressedStorefront($store)) {
                throw new StoreActionBlockedException(
                    'This store has no storefront slug yet, so publishing it would produce no reachable page. Set the slug with the toggle, or the owner sets it in the app.',
                );
            }

            $store->online_store_enabled = $enabled;
            $store->save();
            SyncRowStamp::bump($store);

            if ($enabled) {
                $this->branchSlugs->ensure($store);
            }

            if ($enabled && ($requestedSlug === null || ! $wasEnabled)) {
                $this->optInForOwner($store);
            }

            if ($enabled && ! $wasEnabled) {
                $this->trimmer->trimToCap($store);
            }

            ActivityLog::create([
                'user_id' => Auth::id(),
                'action' => $enabled ? 'STOREFRONT_PUBLISHED' : 'STOREFRONT_UNPUBLISHED',
                'description' => ($enabled ? 'Published' : 'Unpublished')
                    ." the online storefront for store: {$store->name} ({$store->id})"
                    .($slugChangedFrom === null
                        ? ''
                        : " - storefront slug changed from '{$slugChangedFrom}' to '{$store->store_slug}'"),
            ]);

            return $store->refresh();
        });
    }

    /** Switching on (not an address edit of a store already on) is the opt-in a Starter store waits for; see laravel-server/AGENTS.md. */
    private function optInForOwner(Store $store): void
    {
        $owner = User::find($store->user_id);
        if ($owner && $this->entitlements->requiresOwnerOptIn($this->entitlements->effectivePlan($owner))) {
            $this->optIns->optIn($owner, StorefrontOptInService::BY_ADMIN);
        }
    }

    private function isBranchOfAddressedStorefront(Store $store): bool
    {
        return Store::where('user_id', $store->user_id)
            ->where('id', '!=', $store->id)
            ->whereNotNull('store_slug')
            ->where('store_slug', '!=', '')
            ->exists();
    }

    /**
     * Returns the slug that was replaced, or null when nothing changed.
     */
    private function applySlug(Store $store, string $requestedSlug): ?string
    {
        $slug = Str::slug($requestedSlug);

        if ($slug === '' || strlen($slug) > self::MAX_SLUG_LENGTH) {
            throw new StoreActionBlockedException(
                'That is not a usable storefront address. Use letters, numbers and hyphens, up to '.self::MAX_SLUG_LENGTH.' characters.',
            );
        }

        if ($slug === $store->store_slug) {
            return null;
        }

        if (ReservedStoreSlugs::isReserved($slug)) {
            throw new StoreActionBlockedException(ReservedStoreSlugs::MESSAGE);
        }

        $previousSlug = $store->store_slug;

        // withTrashed: store_slug is DB-unique across archived rows too, so an
        // archived store's slug is not actually free to reuse.
        $taken = Store::withTrashed()
            ->where('store_slug', $slug)
            ->where('id', '!=', $store->id)
            ->exists();

        if ($taken) {
            throw new StoreActionBlockedException(
                "Another store already uses the address '{$slug}'. Storefront addresses are public and must be unique, so pick a different one.",
            );
        }

        $store->store_slug = $slug;
        $store->save();
        SyncRowStamp::bump($store);

        if ($store->refresh()->store_slug !== $slug) {
            throw new StoreActionBlockedException(
                "The slug change was rejected - a store's storefront address can only change once every 6 months, and this one changed recently.",
            );
        }

        return $previousSlug;
    }
}
