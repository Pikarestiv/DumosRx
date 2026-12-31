"use client";

import { StoreStorefrontCard } from "./store-storefront-card";
import { StorefrontLookCard } from "./storefront-look-card";
import { StorefrontOtherCard } from "./storefront-other-card";
import { StorefrontPickupCard } from "./storefront-pickup-card";
import { StorefrontPreviewFrame } from "./storefront-preview-frame";
import { StorefrontSaveBar } from "./storefront-save-bar";
import { StorefrontTransferCard } from "./storefront-transfer-card";
import { useStorefrontDraft } from "@/hooks/use-storefront-draft";
import { storefrontFontFaceCss } from "@/lib/storefront-fonts";
import { STOREFRONT_PRESETS } from "@/lib/storefront-presets";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

export function StoreStorefrontTab({ store }: { store: AdminStoreDetail }) {
  const { user } = useAdminAuthStore();
  const editable = checkIsSuperAdmin(user?.role);
  const form = useStorefrontDraft(store, editable);
  const { draft, update } = form;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <style>{storefrontFontFaceCss(STOREFRONT_PRESETS.map((preset) => preset.id))}</style>
      <div className="min-w-0 space-y-6">
        <StoreStorefrontCard store={store} />
        <StorefrontLookCard store={store} draft={draft} editable={editable} update={update} />
        <StorefrontPickupCard store={store} draft={draft} version={form.version} editable={editable} update={update} />
        <StorefrontTransferCard store={store} draft={draft} suggestion={form.suggestion} legacy={form.legacy} editable={editable} update={update} />
        <StorefrontOtherCard store={store} draft={draft} editable={editable} update={update} />
        {editable ? (
          <StorefrontSaveBar changes={form.changes} valid={form.valid} saving={form.saving} onDiscard={form.discard} onSave={form.submit} />
        ) : null}
      </div>
      <aside className="hidden lg:sticky lg:top-6 lg:block">
        <StorefrontPreviewFrame store={store} draft={draft} />
      </aside>
    </div>
  );
}
