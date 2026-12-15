"use client";

import Link from "next/link";
import {
  ShoppingCart,
  ClipboardCheck,
  BarChart3,
  Barcode,
  PackagePlus,
  AlertTriangle,
  LucideIcon,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/lib/context/auth-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { HorizontalScrollFade } from "@/components/ui/scroll-fade";

interface QuickAction {
  label: string;
  mobileLabel?: string;
  icon: LucideIcon;
  href?: string;
  onClick?: () => void;
  /** Only shown to roles with stock-management access (admin/manager/specialist/store_owner). */
  adminOnly?: boolean;
}

const quickActionsConfig: QuickAction[] = [
  {
    label: "New Sale",
    icon: ShoppingCart,
    href: "/pos",
  },
  {
    label: "Add Stock",
    icon: PackagePlus,
    href: "/procurement/new",
    adminOnly: true,
  },
  {
    label: "End of Day",
    icon: ClipboardCheck,
    href: "/reports?tab=daily_close",
  },
  {
    label: "Scan Barcode",
    mobileLabel: "Scan",
    icon: Barcode,
    href: "/pos?action=scan",
  },
  {
    label: "View Reports",
    mobileLabel: "Reports",
    icon: BarChart3,
    href: "/reports",
    adminOnly: true,
  },
  {
    label: "Reorder Stock",
    mobileLabel: "Reorder",
    icon: AlertTriangle,
    href: "/inventory/catalog?status=low_stock",
    adminOnly: true,
  },
];

function QuickActionCard({ action }: { action: QuickAction }) {
  const content = (
    <>
      <div className="p-3 rounded-2xl sm:rounded-xl w-16 h-16 sm:w-auto sm:h-auto border border-primary/20 sm:border-none bg-background sm:bg-primary/10 shadow-sm sm:shadow-none text-primary group-hover:bg-primary/15 transition-transform flex items-center justify-center">
        <action.icon className="h-5 w-5 sm:h-4 sm:w-4" />
      </div>

      <span className="text-xs sm:text-sm font-medium sm:font-semibold text-foreground mt-1">
        {action.mobileLabel ? (
          <>
            <span className="sm:hidden">{action.mobileLabel}</span>
            <span className="hidden sm:inline">{action.label}</span>
          </>
        ) : (
          action.label
        )}
      </span>
    </>
  );

  const className =
    "shrink-0 snap-start w-[64px] sm:w-auto p-0 sm:p-4 bg-transparent sm:bg-card border-none sm:border-solid sm:border sm:border-border rounded-xl transition-all flex flex-col items-center sm:items-start cursor-pointer group outline-none text-center sm:text-left hover:bg-primary/5 sm:hover:border-primary/50";

  if (action.href) {
    return (
      <Link href={action.href} className={className}>
        {content}
      </Link>
    );
  }

  return (
    <button onClick={action.onClick} className={className}>
      {content}
    </button>
  );
}

export function DashboardQuickActions() {
  const { isAdmin, canManageStockBatch } = useAuth();
  const canViewReports = useHasPermission("view_reports");

  const visibleActions = quickActionsConfig
    .filter((action) => !action.adminOnly || isAdmin || canManageStockBatch)
    .map((action) => (action.label === "End of Day" && !canViewReports ? { ...action, href: "/my-day" } : action));

  return (
    <Card className="overflow-hidden h-full p-0 sm:p-5 gap-1 sm:gap-5 flex flex-col border-none shadow-none bg-transparent sm:border-solid sm:border-border sm:shadow-sm sm:bg-card">
      <CardHeader className="p-0">
        <CardTitle className="p-0 font-serif font-semibold">
          Quick Actions
        </CardTitle>
      </CardHeader>

      <CardContent className="p-0">
        <HorizontalScrollFade className="flex overflow-x-auto sm:grid sm:grid-cols-2 gap-4 pb-0 touch-hide-scrollbar snap-x snap-mandatory -mx-0 sm:mx-0 px-0">
          {visibleActions.map((action) => (
            <QuickActionCard key={action.label} action={action} />
          ))}
        </HorizontalScrollFade>
      </CardContent>
    </Card>
  );
}
