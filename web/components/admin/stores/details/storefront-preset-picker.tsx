"use client";

import { StorefrontPresetPreview } from "./storefront-preset-preview";
import { effectiveTheme } from "@/lib/admin/storefront-draft";
import { STOREFRONT_PRESETS, type StorefrontPresetId } from "@/lib/storefront-presets";
import { resolveStorefrontPreset } from "@/lib/storefront-themes";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { cn } from "@/lib/utils";

interface StorefrontPresetPickerProps {
  store: AdminStoreDetail;
  theme: string;
  accent: string | null;
  tagline: string;
  editable: boolean;
  planLabel: string;
  onChoose: (preset: StorefrontPresetId) => void;
}

export function StorefrontPresetPicker({ store, theme, accent, tagline, editable, planLabel, onChoose }: StorefrontPresetPickerProps) {
  const { storefront } = store;
  const shown = effectiveTheme(theme, storefront.entitlements);
  const selectedId = resolveStorefrontPreset(shown, store.store_type).id;
  const known = storefront.available_themes;
  const presets = known ? STOREFRONT_PRESETS.filter((preset) => known.includes(preset.id)) : STOREFRONT_PRESETS;
  const allowed = storefront.entitlements?.allowed_presets;

  return (
    <div role="group" aria-label="Style" className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2">
      {presets.map((preset) => {
        const selected = selectedId === preset.id;
        const outOfPlan = Boolean(allowed) && !allowed?.includes(preset.id);
        return (
          <button
            key={preset.id}
            type="button"
            aria-pressed={selected}
            aria-label={`${preset.label} style`}
            disabled={!editable || (outOfPlan && !selected)}
            onClick={() => (!selected || theme !== shown) && onChoose(preset.id)}
            className={cn(
              "w-40 shrink-0 snap-start space-y-2 rounded-2xl p-1.5 text-left transition-colors disabled:cursor-default sm:w-44",
              selected ? "ring-2 ring-indigo-600 dark:ring-indigo-400" : editable && !outOfPlan && "hover:bg-slate-100 dark:hover:bg-slate-800",
              outOfPlan && !selected && "opacity-60",
            )}
          >
            <StorefrontPresetPreview preset={preset} accent={accent} storeName={store.name} logo={storefront.logo_url} tagline={tagline} />
            <span className="flex items-center justify-between gap-2 px-1 text-sm font-medium text-slate-900 dark:text-slate-100">
              {preset.label}
              {outOfPlan ? <span className="text-xs font-normal text-slate-500 dark:text-slate-400">Not on {planLabel}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
