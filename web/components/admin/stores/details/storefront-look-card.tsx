"use client";

import { SectionCard } from "./store-page-primitives";
import { StorefrontColourRow } from "./storefront-colour-row";
import { StorefrontPresetPicker } from "./storefront-preset-picker";
import { Input } from "@/components/ui/input";
import { colourMode, effectiveTheme, planName, type StorefrontDraft } from "@/lib/admin/storefront-draft";
import { storefrontTaglineKey } from "@/lib/storefront-copy";
import { translate } from "@/lib/storefront-i18n";
import { resolveStorefrontPreset, resolveStorefrontTheme } from "@/lib/storefront-themes";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

interface StorefrontLookCardProps {
  store: AdminStoreDetail;
  draft: StorefrontDraft;
  editable: boolean;
  update: (patch: Partial<StorefrontDraft>) => void;
}

const TAGLINE_MAX = 140;

export function StorefrontLookCard({ store, draft, editable, update }: StorefrontLookCardProps) {
  const { entitlements, plan } = store.storefront;
  const shown = effectiveTheme(draft.theme, entitlements);
  const preset = resolveStorefrontPreset(shown, store.store_type);
  const mode = colourMode(entitlements, draft.theme, store.store_type);
  const standardTagline = translate(draft.locale, storefrontTaglineKey(store));

  return (
    <SectionCard title="Look">
      <div className="space-y-5 p-5 sm:p-6">
        <StorefrontPresetPicker
          store={store}
          theme={draft.theme}
          accent={mode === "accent" ? draft.accent || null : null}
          tagline={draft.tagline.trim() || standardTagline}
          editable={editable}
          planLabel={planName(plan)}
          onChoose={(theme) => update({ theme })}
        />
        {shown !== draft.theme ? (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            Saved as {resolveStorefrontTheme(draft.theme).label}, which {planName(plan)} doesn&apos;t include. Customers see{" "}
            {resolveStorefrontTheme(shown).label}.
          </p>
        ) : null}

        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">Colour</p>
          <StorefrontColourRow
            mode={mode}
            planLabel={planName(plan)}
            preset={preset}
            theme={draft.theme}
            accent={draft.accent}
            editable={editable}
            onTheme={(theme) => update({ theme })}
            onAccent={(accent) => update({ accent })}
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="storefront-tagline" className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Tagline
          </label>
          <Input
            id="storefront-tagline"
            value={draft.tagline}
            maxLength={TAGLINE_MAX}
            disabled={!editable}
            placeholder={standardTagline}
            className="h-11"
            onChange={(event) => update({ tagline: event.target.value })}
          />
          <p className="text-sm text-slate-500 dark:text-slate-400">Leave it empty to use the standard line for this type of store.</p>
        </div>
      </div>
    </SectionCard>
  );
}
