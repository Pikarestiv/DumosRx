"use client";

import type { ReactNode } from "react";

import { SectionCard } from "./store-page-primitives";
import { Switch } from "@/components/ui/switch";
import { planName, type StorefrontDraft } from "@/lib/admin/storefront-draft";
import { LOCALE_NAMES, STOREFRONT_LOCALES, resolveLocale } from "@/lib/storefront-i18n";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

interface StorefrontOtherCardProps {
  store: AdminStoreDetail;
  draft: StorefrontDraft;
  editable: boolean;
  update: (patch: Partial<StorefrontDraft>) => void;
}

interface ToggleRowProps {
  id: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
  children: ReactNode;
}

function ToggleRow({ id, label, checked, disabled, onChange, children }: ToggleRowProps) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
      <div className="min-w-0 space-y-0.5 text-sm text-slate-500 dark:text-slate-400">
        <label htmlFor={id} className="block text-base text-slate-900 dark:text-slate-100">
          {label}
        </label>
        {children}
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

export function StorefrontOtherCard({ store, draft, editable, update }: StorefrontOtherCardProps) {
  const { entitlements, plan } = store.storefront;
  const name = planName(plan);

  return (
    <SectionCard title="Other settings">
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        <ToggleRow id="storefront-services" label="Show services" checked={draft.showServices} disabled={!editable} onChange={(showServices) => update({ showServices })}>
          <p>Customers can book them alone or with products.</p>
          {entitlements && !entitlements.services_on_storefront ? <p>{name} doesn&apos;t show services on the storefront.</p> : null}
        </ToggleRow>
        <ToggleRow id="storefront-switch-language" label="Let visitors switch language" checked={draft.allowSwitch} disabled={!editable} onChange={(allowSwitch) => update({ allowSwitch })}>
          <p className="flex flex-wrap items-center gap-2">
            <label htmlFor="storefront-locale">The store opens in</label>
            <select
              id="storefront-locale"
              value={draft.locale}
              disabled={!editable}
              onChange={(event) => update({ locale: resolveLocale(event.target.value) })}
              className="h-11 rounded-md border border-input bg-background px-2 text-sm text-slate-900 dark:text-slate-100"
            >
              {STOREFRONT_LOCALES.map((code) => (
                <option key={code} value={code}>
                  {LOCALE_NAMES[code]}
                </option>
              ))}
            </select>
          </p>
          {entitlements && !entitlements.visitor_language_switch ? <p>{name} doesn&apos;t let visitors switch language.</p> : null}
        </ToggleRow>
        <ToggleRow id="storefront-owner-look" label="Let the owner change the look" checked={draft.ownerStyle} disabled={!editable} onChange={(ownerStyle) => update({ ownerStyle })}>
          <p>They can do it from their till. Every save updates all storefronts, so this is off by default.</p>
          {entitlements && !entitlements.owner_self_edit_look ? <p>{name} doesn&apos;t let the owner change the look.</p> : null}
        </ToggleRow>
      </div>
    </SectionCard>
  );
}
