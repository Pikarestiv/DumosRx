"use client";

import { SectionCard } from "./store-page-primitives";
import { StorefrontHoursGroups } from "./storefront-hours-groups";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { WHATSAPP_PATTERN, pickupOptions, planName, type StorefrontDraft } from "@/lib/admin/storefront-draft";
import { storefrontExamplesFor } from "@/lib/admin/storefront-examples";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

interface StorefrontPickupCardProps {
  store: AdminStoreDetail;
  draft: StorefrontDraft;
  version: number;
  editable: boolean;
  update: (patch: Partial<StorefrontDraft>) => void;
}

const LABEL = "text-sm font-medium text-slate-900 dark:text-slate-100";
const NOTE = "text-sm text-slate-500 dark:text-slate-400";
const SELECT = "flex h-11 w-full rounded-md border border-input bg-background px-3 text-sm";

export function StorefrontPickupCard({ store, draft, version, editable, update }: StorefrontPickupCardProps) {
  const examples = storefrontExamplesFor(store.currency);
  const { entitlements, plan } = store.storefront;
  const whatsappValid = draft.whatsapp.trim() === "" || WHATSAPP_PATTERN.test(draft.whatsapp.trim());

  return (
    <SectionCard title="Pickup and delivery">
      <div className="space-y-5 p-5 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="storefront-whatsapp" className={LABEL}>
              WhatsApp for orders
            </label>
            <Input
              id="storefront-whatsapp"
              value={draft.whatsapp}
              disabled={!editable}
              aria-invalid={!whatsappValid}
              placeholder={examples.whatsapp}
              className="h-11"
              onChange={(event) => update({ whatsapp: event.target.value })}
            />
            {!whatsappValid ? <p className="text-xs text-destructive">Start with + and the country code, e.g. {examples.whatsapp}.</p> : null}
            {entitlements && !entitlements.checkout_whatsapp ? (
              <p className={NOTE}>{planName(plan)} doesn&apos;t show the WhatsApp number on the storefront.</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <label htmlFor="storefront-pickup" className={LABEL}>
              Ready for pickup in
            </label>
            <select
              id="storefront-pickup"
              value={draft.pickup}
              disabled={!editable}
              onChange={(event) => update({ pickup: event.target.value })}
              className={SELECT}
            >
              <option value="">Don&apos;t show</option>
              {pickupOptions(draft.pickup).map((minutes) => (
                <option key={minutes} value={String(minutes)}>
                  {minutes} minutes
                </option>
              ))}
            </select>
          </div>
        </div>

        <StorefrontHoursGroups key={version} hours={draft.hours} onChange={(hours) => update({ hours })} disabled={!editable} />

        <div className="flex items-center justify-between gap-4">
          <label htmlFor="storefront-delivers" className="min-w-0">
            <span className="block text-slate-900 dark:text-slate-100">This store delivers</span>
            <span className={NOTE}>Off means pickup only.</span>
          </label>
          <Switch
            id="storefront-delivers"
            checked={draft.deliveryAvailable}
            disabled={!editable}
            onCheckedChange={(deliveryAvailable) => update({ deliveryAvailable })}
          />
        </div>
        {draft.deliveryAvailable ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="storefront-delivery-note" className={LABEL}>
                Delivery note
              </label>
              <Input
                id="storefront-delivery-note"
                value={draft.deliveryNote}
                maxLength={255}
                disabled={!editable}
                placeholder={examples.delivery}
                className="h-11"
                onChange={(event) => update({ deliveryNote: event.target.value })}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <label htmlFor="storefront-pay-on-delivery" className="min-w-0">
                <span className="block text-slate-900 dark:text-slate-100">Customers can pay when the order is delivered</span>
                <span className={NOTE}>If off, delivery customers must pay by transfer, mobile money or online.</span>
              </label>
              <Switch
                id="storefront-pay-on-delivery"
                checked={draft.payOnDelivery}
                disabled={!editable}
                onCheckedChange={(payOnDelivery) => update({ payOnDelivery })}
              />
            </div>
          </div>
        ) : null}
      </div>
    </SectionCard>
  );
}
