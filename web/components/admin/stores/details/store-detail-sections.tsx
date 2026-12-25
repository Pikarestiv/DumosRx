"use client";

import { Activity, Receipt } from "lucide-react";
import { DetailCard } from "./store-detail-primitives";
import type { AdminStoreDetail } from "@/lib/types/admin";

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
                  {txn.date}
                  {txn.reference ? ` · ${txn.reference}` : ""}
                </p>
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
