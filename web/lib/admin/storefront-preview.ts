import { fullSettings, type StorefrontDraft } from "@/lib/admin/storefront-draft";
import type { StorefrontProfile, StorefrontStore } from "@/lib/api/storefront-data";
import { getStorefrontPreset } from "@/lib/storefront-presets";
import { DEFAULT_STOREFRONT_THEME_ID } from "@/lib/storefront-themes";
import type { StorefrontProduct } from "@/lib/types/storefront";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

export const STOREFRONT_PREVIEW_PATH = "/storefront-preview";
export const PREVIEW_PRODUCT_COUNT = 4;

export interface StorefrontPreviewMessage {
  type: "storefront-preview";
  slug: string;
  store: StorefrontStore;
  storefront: StorefrontProfile;
  products: StorefrontProduct[];
  sample: boolean;
}

export const isPreviewMessage = (data: unknown): data is StorefrontPreviewMessage =>
  typeof data === "object" && data !== null && (data as { type?: unknown }).type === "storefront-preview";

export function previewProfile(draft: StorefrontDraft, store: AdminStoreDetail): StorefrontProfile {
  const { entitlements, logo_url: logo, store_slug: slug } = store.storefront;
  const allows = (flag: "custom_accent_colour" | "checkout_whatsapp" | "visitor_language_switch" | "services_on_storefront") =>
    !entitlements || entitlements[flag];
  const outOfPlan = Boolean(entitlements && getStorefrontPreset(draft.theme) && !entitlements.allowed_presets.includes(draft.theme));
  const settings = fullSettings(draft, false);

  return {
    id: store.id,
    slug: slug ?? "",
    name: store.name,
    theme: outOfPlan ? (entitlements?.allowed_presets[0] ?? DEFAULT_STOREFRONT_THEME_ID) : draft.theme,
    accent: allows("custom_accent_colour") ? settings.accent : null,
    tagline: settings.tagline,
    whatsapp: allows("checkout_whatsapp") ? settings.whatsapp : null,
    pickup_minutes: settings.pickup_minutes,
    opening_hours: settings.opening_hours,
    delivery_available: settings.delivery_available,
    show_services: allows("services_on_storefront") && settings.show_services,
    locale: settings.locale,
    enabled_locales: allows("visitor_language_switch") ? settings.enabled_locales : [draft.locale],
    logo_url: logo,
  };
}
