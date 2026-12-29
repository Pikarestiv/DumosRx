"use client";

import Link from "next/link";
import { BarChart3, ClipboardCheck, PackagePlus, ScanBarcode, Truck, Wallet, type LucideIcon } from "lucide-react";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { cn } from "@/lib/utils";
import { CARD_LINK, DASHBOARD_CARD } from "./today-stat-card";

interface QuickAction {
  label: string;
  icon: LucideIcon;
  href: string;
}

export function useQuickActions(): QuickAction[] {
  const canSell = useHasPermission("process_sales");
  const canOrder = useHasPermission(["manage_purchase_orders", "receive_purchase_orders"]);
  const canReorder = useHasPermission("manage_purchase_orders");
  const canSeeStoreDay = useHasPermission("view_reports");
  const canSeeOwnDay = useHasPermission(["process_sales", "run_daily_close"]);
  const canRecordExpense = useHasPermission("record_expenses");

  const dailyCloseHref = canSeeStoreDay ? "/reports?tab=daily_close" : canSeeOwnDay ? "/my-day" : null;
  const actions: (QuickAction | false)[] = [
    canSell && { label: "Scan", icon: ScanBarcode, href: "/pos?action=scan" },
    canOrder && { label: "Add stock", icon: PackagePlus, href: "/procurement/new" },
    !!dailyCloseHref && { label: "Daily close", icon: ClipboardCheck, href: dailyCloseHref },
    canReorder && { label: "Reorder", icon: Truck, href: "/inventory/catalog?status=low_stock" },
    canRecordExpense && { label: "Add expense", icon: Wallet, href: "/expenses?action=add" },
    canSeeStoreDay && { label: "Reports", icon: BarChart3, href: "/reports" },
  ];
  return actions.filter((action): action is QuickAction => !!action);
}

export function DashboardQuickActions({ className }: { className?: string }) {
  const actions = useQuickActions();
  if (actions.length === 0) return null;

  return (
    <nav aria-label="Quick actions" className={cn("grid grid-cols-3 gap-3", className)}>
      {actions.map((action) => (
        <Link
          key={action.label}
          href={action.href}
          className={cn(
            DASHBOARD_CARD,
            CARD_LINK,
            "flex min-h-24 min-w-0 flex-col items-center justify-center gap-2.5 px-1 py-3.5 text-center text-sm font-semibold text-foreground",
          )}
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <action.icon aria-hidden="true" className="h-5 w-5" />
          </span>
          {action.label}
        </Link>
      ))}
    </nav>
  );
}
