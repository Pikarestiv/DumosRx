"use client";

import { SectionCard } from "./store-page-primitives";
import { Input } from "@/components/ui/input";
import { ACCOUNT_NUMBER_PATTERN, planName, type StorefrontDraft, type TransferSuggestion } from "@/lib/admin/storefront-draft";
import { storefrontExamplesFor } from "@/lib/admin/storefront-examples";
import type { TransferFields } from "@/lib/admin/transfer-note";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

interface StorefrontTransferCardProps {
  store: AdminStoreDetail;
  draft: StorefrontDraft;
  suggestion: TransferSuggestion | null;
  legacy: boolean;
  editable: boolean;
  update: (patch: Partial<StorefrontDraft>) => void;
}

const LABEL = "text-sm font-medium text-slate-900 dark:text-slate-100";
const TEXTAREA = "flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

const FIELDS: { key: keyof TransferFields; id: string; label: string; max: number }[] = [
  { key: "bankName", id: "storefront-bank", label: "Bank", max: 100 },
  { key: "accountNumber", id: "storefront-account-number", label: "Account number", max: 34 },
  { key: "accountName", id: "storefront-account-name", label: "Account name", max: 120 },
];

export function StorefrontTransferCard({ store, draft, suggestion, legacy, editable, update }: StorefrontTransferCardProps) {
  const { entitlements, plan } = store.storefront;
  const numberValid = draft.accountNumber.trim() === "" || ACCOUNT_NUMBER_PATTERN.test(draft.accountNumber.trim());

  return (
    <SectionCard title="Paying by transfer" description="Customers see this at checkout. Leave it empty to hide transfers.">
      <div className="space-y-5 p-5 sm:p-6">
        {entitlements && !entitlements.checkout_transfer_mobile_money ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{planName(plan)} doesn&apos;t show transfers at checkout.</p>
        ) : null}

        {legacy ? (
          <div className="space-y-2">
            <label htmlFor="storefront-payment-instructions" className={LABEL}>
              How to pay by transfer or mobile money
            </label>
            <textarea
              id="storefront-payment-instructions"
              value={draft.paymentInstructions}
              maxLength={1000}
              rows={4}
              disabled={!editable}
              placeholder={storefrontExamplesFor(store.currency).payment}
              onChange={(event) => update({ paymentInstructions: event.target.value })}
              className={TEXTAREA}
            />
          </div>
        ) : (
          <>
            {suggestion?.kind === "split" ? (
              <p className="text-sm text-slate-600 dark:text-slate-300">We split the old note into these fields. Check them and save.</p>
            ) : null}
            {suggestion?.kind === "unsplit" ? (
              <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm dark:border-amber-900 dark:bg-amber-950">
                <p className="font-medium text-amber-900 dark:text-amber-200">Customers see this note today:</p>
                <p className="whitespace-pre-line text-slate-900 dark:text-slate-100">{suggestion.text}</p>
                <p className="text-amber-900 dark:text-amber-200">
                  Fill in the fields. The old note is kept below as Other ways to pay until you change it.
                </p>
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-3">
              {FIELDS.map(({ key, id, label, max }) => (
                <div key={key} className="space-y-2">
                  <label htmlFor={id} className={LABEL}>
                    {label}
                  </label>
                  <Input
                    id={id}
                    value={draft[key]}
                    maxLength={max}
                    disabled={!editable}
                    aria-invalid={key === "accountNumber" && !numberValid}
                    className="h-11"
                    onChange={(event) => update({ [key]: event.target.value })}
                  />
                </div>
              ))}
            </div>
            {!numberValid ? <p className="text-xs text-destructive">Use 4 to 34 letters, digits, spaces or dashes.</p> : null}
            <div className="space-y-2">
              <label htmlFor="storefront-transfer-note" className={LABEL}>
                Other ways to pay (mobile money, notes)
              </label>
              <textarea
                id="storefront-transfer-note"
                value={draft.transferNote}
                maxLength={600}
                rows={3}
                disabled={!editable}
                onChange={(event) => update({ transferNote: event.target.value })}
                className={TEXTAREA}
              />
            </div>
          </>
        )}
      </div>
    </SectionCard>
  );
}
