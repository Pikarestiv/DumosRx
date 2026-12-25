"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { currencyLabel, paymentSentence, showsPcnLicence, storeTypeLabel, timezoneLabel } from "@/lib/admin/store-details-format";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { StoreProfileEditDialog } from "./store-profile-edit-dialog";
import { InfoRow, SectionCard } from "./store-page-primitives";

const NOT_ADDED = <span className="text-amber-700 dark:text-amber-400">Not added</span>;
const MUTED = "text-slate-500 dark:text-slate-400";

const orNotAdded = (value: string | null | undefined) => (value ? value : NOT_ADDED);

const fullAddress = (address: string | null, location: string | null) =>
  !address || !location || address.toLowerCase().includes(location.toLowerCase()) ? address || location : `${address}, ${location}`;

export function StoreProfileSection({ store }: { store: AdminStoreDetail }) {
  const canEdit = checkIsSuperAdmin(useAdminAuthStore((state) => state.user?.role));
  const [editOpen, setEditOpen] = useState(false);

  return (
    <SectionCard
      title="Store details"
      action={
        canEdit ? (
          <Button variant="outline" className="h-11 gap-2 rounded-xl font-semibold dark:border-slate-800" onClick={() => setEditOpen(true)}>
            <Pencil className="h-4 w-4" aria-hidden />
            Edit
          </Button>
        ) : null
      }
    >
      <dl>
        <InfoRow label="Name">{store.name}</InfoRow>
        <InfoRow label="Type">{storeTypeLabel(store.store_type) ?? NOT_ADDED}</InfoRow>
        <InfoRow label="Address">{orNotAdded(fullAddress(store.address, store.location))}</InfoRow>
        <InfoRow label="Phone">{orNotAdded(store.phone)}</InfoRow>
        <InfoRow label="Email">{orNotAdded(store.email)}</InfoRow>
        <InfoRow label="Money">{currencyLabel(store.currency)}</InfoRow>
        <InfoRow label="Time zone">{timezoneLabel(store.timezone)}</InfoRow>
        <InfoRow label="VAT">{store.vat_percentage != null && store.vat_percentage !== "" ? `${store.vat_percentage}%` : NOT_ADDED}</InfoRow>
        {showsPcnLicence(store) && <InfoRow label="PCN licence">{orNotAdded(store.pcn_license)}</InfoRow>}
        <InfoRow label="CAC number">{orNotAdded(store.registration_number)}</InfoRow>
      </dl>
      {store.suspension_reason && (
        <p className="border-t border-slate-100 px-5 py-3.5 text-rose-700 sm:px-6 dark:border-slate-800 dark:text-rose-400">
          Suspended: {store.suspension_reason}
        </p>
      )}
      <p className={`border-t border-slate-100 px-5 py-3.5 text-sm sm:px-6 dark:border-slate-800 ${MUTED}`}>
        Store ID <span className="break-all font-mono">{store.id}</span>
      </p>
      {canEdit && <StoreProfileEditDialog store={store} open={editOpen} onOpenChange={setEditOpen} />}
    </SectionCard>
  );
}

export function HowCustomersPaySection({ store }: { store: AdminStoreDetail }) {
  const isSuperAdmin = checkIsSuperAdmin(useAdminAuthStore((state) => state.user?.role));
  const payments = store.payments;

  return (
    <SectionCard title="How customers pay">
      <dl>
        <InfoRow label="In the shop">{paymentSentence(payments.enabled_payment_methods)}</InfoRow>
        <InfoRow label="Card online">
          <span className={payments.paystack_connected ? undefined : MUTED}>{payments.paystack_connected ? "Paystack connected" : "Paystack not connected"}</span>
          {isSuperAdmin && payments.subaccount_code && <span className={`block font-mono text-xs ${MUTED}`}>{payments.subaccount_code}</span>}
        </InfoRow>
      </dl>
    </SectionCard>
  );
}
