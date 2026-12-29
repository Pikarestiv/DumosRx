"use client";

import { Button } from "@/components/ui/button";
import { useSystemConfig } from "@/lib/api/hooks";
import { useStoreRowPermissions } from "@/hooks/use-store-menu-items";
import { isPaidPlan, planPrice } from "@/lib/admin/change-plan";
import { toSummary } from "@/lib/admin/store-detail-summary";
import { paidLines, planName, planStatusLine, priceLine } from "@/lib/admin/store-overview-format";
import type { StoreActions } from "@/hooks/use-store-actions";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import type { SubscriptionConfig } from "@/lib/types/admin";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { SectionCard } from "./store-page-primitives";

function usePlanPrice(store: AdminStoreDetail): number | null {
  const config = useSystemConfig("subscription_plans");
  const name = store.plan_summary?.name;
  const cycle = store.plan_summary?.billing_cycle;
  if (!isPaidPlan(name) || !cycle) return null;
  return planPrice(config.data as Partial<SubscriptionConfig> | undefined, name, cycle);
}

export function StorePlanCard({ store, actions, now = new Date() }: { store: AdminStoreDetail; actions: StoreActions; now?: Date }) {
  const can = useStoreRowPermissions();
  const price = priceLine(store, usePlanPrice(store));
  const paid = paidLines(store);
  const scheduled = store.subscription?.scheduled ?? null;

  return (
    <SectionCard
      title="Plan"
      action={
        can.canGrantTrials ? (
          <Button variant="outline" className="h-11 rounded-xl font-semibold dark:border-slate-800" onClick={() => actions.handlers.handleOpenChangePlan(toSummary(store))}>
            Change plan
          </Button>
        ) : null
      }
    >
      <div className="px-5 py-5 sm:px-6">
        <p className="text-slate-900 dark:text-white">
          <span className="font-serif text-2xl font-bold">{planName(store)}</span>
          {price && <span className="ml-2 text-slate-600 dark:text-slate-400">{price}</span>}
        </p>
        <p className="mt-1 text-slate-600 dark:text-slate-400">{planStatusLine(store, now)}</p>
        {scheduled && (
          <p className="mt-1 text-slate-600 dark:text-slate-400">
            Next: <span className="capitalize">{scheduled.plan}</span> from {formatDateSafe(scheduled.start_date, "dd/MM/yyyy HH:mm")} to{" "}
            {formatDateSafe(scheduled.end_date, "dd/MM/yyyy HH:mm")}, already paid.
          </p>
        )}
      </div>
      {paid && (
        <div className="border-t border-slate-200 px-5 py-4 text-sm text-slate-600 sm:px-6 dark:border-slate-800 dark:text-slate-400">
          {paid.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <button
            type="button"
            className="mt-1 min-h-11 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            onClick={() => actions.handlers.handleViewBilling(toSummary(store))}
          >
            See payments
          </button>
        </div>
      )}
    </SectionCard>
  );
}
