"use client";

import { useRouter } from "next/navigation";
import { AlertTriangle, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useStoreRowPermissions } from "@/hooks/use-store-menu-items";
import { adminStoreDetailPath } from "@/lib/admin-routes";
import { toSummary } from "@/lib/admin/store-detail-summary";
import { storeNeedsYou, type NeedsYouItem } from "@/lib/admin/store-needs-you";
import { checkHasPermission, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { cn } from "@/lib/utils";
import type { StoreActions } from "@/hooks/use-store-actions";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { SectionCard } from "./store-page-primitives";

const ICON_TONE = new Map<NeedsYouItem["tone"], string>([
  ["danger", "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300"],
  ["warning", "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300"],
]);

function useItemAction(store: AdminStoreDetail, actions: StoreActions) {
  const router = useRouter();
  const can = useStoreRowPermissions();
  const user = useAdminAuthStore((state) => state.user);
  const canViewSync = checkHasPermission(user, "view_platform_health");
  const summary = toSummary(store);

  return (item: NeedsYouItem): { label: string; onClick: () => void } | null => {
    switch (item.key) {
      case "stuck":
        return canViewSync ? { label: "See the errors", onClick: () => router.replace(`${adminStoreDetailPath(store.id)}&tab=sync`, { scroll: false }) } : null;
      case "trial":
      case "overdue":
        return can.canGrantTrials ? { label: "Change plan", onClick: () => actions.handlers.handleOpenChangePlan(summary) } : null;
      case "suspended":
        return can.canManageAccountStatus ? { label: "Unsuspend", onClick: () => actions.handlers.handleUnsuspend(summary) } : null;
      case "offline":
      case "quiet":
        return null;
    }
  };
}

export function StoreNeedsYouCard({ store, actions, now = new Date() }: { store: AdminStoreDetail; actions: StoreActions; now?: Date }) {
  const items = storeNeedsYou(store, now);
  const actionFor = useItemAction(store, actions);
  if (items.length === 0) return null;

  return (
    <SectionCard title="Needs you">
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {items.map((item) => {
          const Icon = item.key === "quiet" || item.key === "trial" ? Clock : AlertTriangle;
          const action = actionFor(item);
          return (
            <li key={item.key} className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:px-6">
              <div className="flex min-w-0 flex-1 gap-4">
                <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", ICON_TONE.get(item.tone))}>
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white">{item.title}</p>
                  <p className="mt-1 text-slate-600 dark:text-slate-400">{item.body}</p>
                </div>
              </div>
              {action && (
                <Button variant="outline" className="h-11 w-full rounded-xl font-semibold sm:w-auto dark:border-slate-800" onClick={action.onClick}>
                  {action.label}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}
