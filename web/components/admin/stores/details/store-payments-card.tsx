"use client";

import { parse, parseISO } from "date-fns";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { BillingRebateNote } from "@/components/admin/billing-rebate-note";
import { paidLines, planStatusLine } from "@/lib/admin/store-overview-format";
import type { AdminBillingTransaction } from "@/lib/types/admin";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { SectionCard } from "./store-page-primitives";

const CYCLES = new Map([
  ["monthly", "one month"],
  ["month", "one month"],
  ["yearly", "one year"],
  ["annually", "one year"],
  ["annual", "one year"],
  ["year", "one year"],
]);

const METHODS = new Map([
  ["transfer", "transfer"],
  ["bank_transfer", "transfer"],
  ["card_pos", "card (POS)"],
  ["mobile_money", "mobile money"],
  ["ussd", "USSD"],
  ["qr", "QR"],
  ["other", ""],
]);

function paymentTitle(txn: AdminBillingTransaction): string {
  const plan = txn.desc.replace(/ Plan$/, "");
  const cycle = CYCLES.get(txn.billing_cycle?.toLowerCase() ?? "");
  return cycle ? `${plan}, ${cycle}` : plan;
}

function paymentDetail(txn: AdminBillingTransaction): string {
  const method = txn.payment_method ? (METHODS.get(txn.payment_method) ?? txn.payment_method.replace(/_/g, " ")) : "";
  const paidTo = txn.period_end ? formatDateSafe(parseISO(txn.period_end), "dd/MM/yyyy", "") : "";
  const paid = formatDateSafe(txn.created_at, "dd/MM/yyyy HH:mm", "") || formatDateSafe(parse(txn.date, "MMM d, yyyy", new Date()), "dd/MM/yyyy", txn.date);
  return `${paid}${method ? `, by ${method}` : ""}.${paidTo ? ` To ${paidTo}.` : ""}`;
}

export function StorePaymentsCard({ store }: { store: AdminStoreDetail }) {
  const transactions = store.recent_transactions;
  if (!transactions) return null;
  const footer = [...(paidLines(store) ?? []), planStatusLine(store, new Date())];

  return (
    <SectionCard title="Payments to DumosRx">
      {transactions.length === 0 ? (
        <p className="px-5 py-5 text-slate-600 sm:px-6 dark:text-slate-400">No payments to DumosRx yet.</p>
      ) : (
        <ul>
          {transactions.map((txn) => {
            const success = txn.status.toLowerCase() === "success";
            return (
              <li key={txn.id} className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6 dark:border-slate-800">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white">{paymentTitle(txn)}</p>
                  <p className="text-slate-500 dark:text-slate-400">{paymentDetail(txn)}</p>
                  <BillingRebateNote txn={txn} />
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-semibold tabular-nums text-slate-900 dark:text-white">{txn.amount}</p>
                  {!success && <p className="text-sm font-medium text-amber-700 dark:text-amber-400">{txn.status}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="space-y-1 border-t border-slate-200 px-5 py-4 text-slate-600 sm:px-6 dark:border-slate-800 dark:text-slate-400">
        {footer.map((line) => <p key={line}>{line}</p>)}
      </div>
    </SectionCard>
  );
}
