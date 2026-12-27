"use client";

import { useState } from "react";
import {
  Activity,
  CreditCard,
  Pencil,
  Receipt,
  RefreshCw,
  Store as StoreIcon,
  User as UserIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { DetailCard, DeviceIdValue, Field } from "./store-detail-primitives";
import { StoreOwnerEditDialog } from "./store-owner-edit-dialog";
import { StoreProfileEditDialog } from "./store-profile-edit-dialog";
import { BillingRebateNote } from "@/components/admin/billing-rebate-note";
import type { AdminStoreDetail } from "@/lib/types/admin";

export function StoreProfileCard({ store }: { store: AdminStoreDetail }) {
  const viewerRole = useAdminAuthStore((state) => state.user?.role);
  const canEdit = checkIsSuperAdmin(viewerRole);
  const [editOpen, setEditOpen] = useState(false);

  return (
    <DetailCard
      title="Store Profile"
      icon={<StoreIcon className="h-4 w-4" />}
      action={
        canEdit ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 rounded-xl text-xs font-bold"
            onClick={() => setEditOpen(true)}
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit Profile
          </Button>
        ) : null
      }
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label="Store Name" value={store.name} />
        <Field label="Store ID" value={store.id} mono />
        <Field label="Store Type" value={store.store_type} />
        <Field label="Address" value={store.address} />
        <Field label="Location" value={store.location} />
        <Field label="Phone" value={store.phone} />
        <Field label="Email" value={store.email} />
        <Field label="Currency" value={store.currency} />
        <Field label="Timezone" value={store.timezone} />
        <Field label="VAT" value={store.vat_percentage != null ? `${store.vat_percentage}%` : null} />
        <Field label="PCN Licence" value={store.pcn_license} />
        <Field label="Registration No." value={store.registration_number} />
        <Field label="Created" value={store.created_at} />
      </div>
      {store.suspension_reason ? (
        <div className="rounded-xl bg-rose-500/10 p-3">
          <p className="text-[10px] font-bold uppercase tracking-widest text-rose-500">
            Suspension Reason
          </p>
          <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
            {store.suspension_reason}
          </p>
        </div>
      ) : null}
      {canEdit ? (
        <StoreProfileEditDialog store={store} open={editOpen} onOpenChange={setEditOpen} />
      ) : null}
    </DetailCard>
  );
}

export function StoreOwnerCard({ store }: { store: AdminStoreDetail }) {
  const owner = store.owner;
  const viewerRole = useAdminAuthStore((state) => state.user?.role);
  const canEdit = checkIsSuperAdmin(viewerRole) && owner !== null;
  const [editOpen, setEditOpen] = useState(false);

  return (
    <DetailCard
      title="Owner Account"
      icon={<UserIcon className="h-4 w-4" />}
      action={
        canEdit ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 rounded-xl text-xs font-bold"
            onClick={() => setEditOpen(true)}
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit Owner
          </Button>
        ) : null
      }
    >
      {owner ? (
        <div className="grid grid-cols-2 gap-4">
          <Field label="Name" value={owner.name} />
          <Field label="Role" value={owner.role} />
          <Field label="Email" value={owner.email} />
          <Field label="Phone" value={owner.phone} />
          <Field label="Account Status" value={owner.status} />
          <Field label="Last Login" value={owner.last_login_human} />
          <Field label="Member Since" value={owner.joined_at} />
          <Field label="User ID" value={owner.id} mono />
          {owner.deletion_requested ? (
            <div className="col-span-2">
              <Badge variant="destructive" className="font-bold">
                Account deletion requested
              </Badge>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-sm font-medium text-slate-500">
          This store has no owner account attached.
        </p>
      )}
      {canEdit && owner ? (
        <StoreOwnerEditDialog owner={owner} open={editOpen} onOpenChange={setEditOpen} />
      ) : null}
    </DetailCard>
  );
}

export function StoreSubscriptionCard({ store }: { store: AdminStoreDetail }) {
  const subscription = store.subscription;

  return (
    <DetailCard title="Subscription" icon={<CreditCard className="h-4 w-4" />}>
      {subscription ? (
        <div className="grid grid-cols-2 gap-4">
          <Field
            label="Plan"
            value={
              <span className="capitalize">
                {subscription.plan}
                {subscription.is_trial ? (
                  <Badge className="ml-2 bg-amber-500 hover:bg-amber-600">Trial</Badge>
                ) : null}
              </span>
            }
          />
          <Field label="Status" value={<span className="capitalize">{subscription.status}</span>} />
          <Field label="Started" value={subscription.start_date} />
          <Field label="Ends" value={subscription.end_date} />
          <Field
            label="Days Remaining"
            value={subscription.days_remaining != null ? `${subscription.days_remaining} days` : null}
          />
          <Field label="Lifetime Revenue" value={store.revenue} />
          {subscription.scheduled ? (
            <Field
              label="Scheduled Next"
              value={
                <span className="capitalize">
                  {subscription.scheduled.plan} from {formatDateSafe(subscription.scheduled.start_date, "dd/MM/yyyy HH:mm")} to{" "}
                  {formatDateSafe(subscription.scheduled.end_date, "dd/MM/yyyy HH:mm")}
                  <Badge className="ml-2 bg-indigo-600 hover:bg-indigo-700">Scheduled</Badge>
                </span>
              }
            />
          ) : null}
        </div>
      ) : (
        <p className="text-sm font-medium text-slate-500">
          No subscription record for this store&apos;s owner.
        </p>
      )}
    </DetailCard>
  );
}

export function StoreSyncCard({ store }: { store: AdminStoreDetail }) {
  return (
    <DetailCard title="Sync Settings" icon={<RefreshCw className="h-4 w-4" />}>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Last Sync" value={store.sync.last_sync_human} />
        <Field label="Auto Sync" value={store.sync.auto_sync_enabled ? "Enabled" : "Disabled"} />
        <Field
          label="Sync Interval"
          value={store.sync.auto_sync_interval != null ? `${store.sync.auto_sync_interval} min` : null}
        />
        <Field
          label="Device ID"
          value={
            <DeviceIdValue deviceId={store.sync.device_id} deviceLabel={store.sync.device_label} />
          }
          mono
        />
      </div>
    </DetailCard>
  );
}

function normalizeEnabledPaymentMethods(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string");
  }

  if (typeof value === "string") {
    try {
      return normalizeEnabledPaymentMethods(JSON.parse(value));
    } catch {
      return [];
    }
  }

  return [];
}

export function StorePaymentsCard({ store }: { store: AdminStoreDetail }) {
  const payments = store.payments;
  const enabledPaymentMethods = normalizeEnabledPaymentMethods(
    payments.enabled_payment_methods,
  );

  return (
    <DetailCard title="Payments" icon={<Receipt className="h-4 w-4" />}>
      <div className="grid grid-cols-2 gap-4">
        <Field
          label="Paystack Subaccount"
          value={payments.paystack_connected ? "Connected" : "Not connected"}
        />
        <Field label="Subaccount Code" value={payments.subaccount_code} mono />
        <Field label="Bank Code" value={payments.bank_code} mono />
        <Field
          label="Settlement Account"
          value={payments.account_number_last4 ? `•••• ${payments.account_number_last4}` : null}
        />
        <Field
          label="Payment Account Required"
          value={payments.require_payment_account ? "Yes" : "No"}
        />
        <Field
          label="Enabled Methods"
          value={enabledPaymentMethods.length > 0 ? enabledPaymentMethods.join(", ") : null}
        />
      </div>
    </DetailCard>
  );
}

export function StoreRecentTransactionsCard({ store }: { store: AdminStoreDetail }) {
  const transactions = store.recent_transactions;

  if (!transactions) return null;

  return (
    <DetailCard title="Recent Transactions" icon={<Receipt className="h-4 w-4" />}>
      {transactions.length === 0 ? (
        <p className="text-sm font-medium text-slate-500">No payment transactions recorded.</p>
      ) : (
        <ul className="space-y-2">
          {transactions.map((txn) => (
            <li
              key={txn.id}
              className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 p-3"
            >
              <div className="min-w-0">
                <p className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                  {txn.desc}
                </p>
                <p className="text-[11px] text-slate-400 truncate">
                  {formatDateSafe(txn.created_at, "dd/MM/yyyy HH:mm", txn.date)}
                  {txn.reference ? ` · ${txn.reference}` : ""}
                </p>
                <BillingRebateNote txn={txn} />
              </div>
              <div className="text-right shrink-0">
                <p className="font-black text-sm">{txn.amount}</p>
                <p
                  className={`text-[11px] font-bold ${
                    txn.status.toLowerCase() === "success"
                      ? "text-emerald-500"
                      : txn.status.toLowerCase() === "failed"
                        ? "text-rose-500"
                        : "text-amber-500"
                  }`}
                >
                  {txn.status}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </DetailCard>
  );
}

export function StoreRecentActivityCard({ store }: { store: AdminStoreDetail }) {
  return (
    <DetailCard title="Recent Activity" icon={<Activity className="h-4 w-4" />}>
      {store.recent_activity.length === 0 ? (
        <p className="text-sm font-medium text-slate-500">No activity recorded for this store.</p>
      ) : (
        <ul className="space-y-3">
          {store.recent_activity.map((entry) => (
            <li key={entry.id} className="flex items-start gap-3">
              <div className="mt-1.5 h-2 w-2 rounded-full bg-indigo-500 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {entry.action}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                  {entry.description}
                </p>
                <p className="text-[10px] uppercase tracking-widest text-slate-400">
                  {entry.actor ? `${entry.actor} · ` : ""}
                  {entry.at}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </DetailCard>
  );
}
