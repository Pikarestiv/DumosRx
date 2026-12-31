"use client";

import Link from "next/link";
import {
  Activity,
  Banknote,
  FileText,
  Package,
  PackagePlus,
  Pill,
  RotateCcw,
  ShoppingCart,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { groupByDay, type ActivityTone } from "@/lib/utils/dashboard-activity-display";
import { useDashboardActivityFeed, type DashboardActivityRow } from "@/lib/hooks/use-dashboard-activity-feed";
import type { ActivityFeedItem } from "@/lib/types/dashboard-activity";

const ICONS = new Map<string, { icon: LucideIcon; tint: string }>([
  ["sale", { icon: ShoppingCart, tint: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" }],
  ["prescription_sale", { icon: Pill, tint: "bg-violet-500/10 text-violet-700 dark:text-violet-400" }],
  ["return", { icon: RotateCcw, tint: "bg-amber-500/10 text-amber-700 dark:text-amber-400" }],
  ["purchase_order", { icon: Truck, tint: "bg-slate-500/10 text-slate-600 dark:text-slate-300" }],
  ["product", { icon: Package, tint: "bg-slate-500/10 text-slate-600 dark:text-slate-300" }],
  ["expense", { icon: Banknote, tint: "bg-red-500/10 text-red-700 dark:text-red-400" }],
  ["stock_movement", { icon: PackagePlus, tint: "bg-blue-500/10 text-blue-700 dark:text-blue-400" }],
  ["prescription", { icon: FileText, tint: "bg-violet-500/10 text-violet-700 dark:text-violet-400" }],
]);

const AMOUNT_TONE: Record<ActivityTone, string> = {
  in: "text-foreground font-semibold",
  out: "text-red-600 dark:text-red-400 font-semibold",
  pending: "text-muted-foreground font-medium",
  plain: "text-foreground font-semibold",
};

function ActivityRow({ row, onClick }: { row: DashboardActivityRow; onClick?: (activity: ActivityFeedItem) => void }) {
  const { icon: Icon, tint } = ICONS.get(row.displayType) ?? { icon: Activity, tint: "bg-muted text-muted-foreground" };
  const content = (
    <>
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", tint)}>
        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium leading-snug text-foreground">{row.display.title}</span>
        {row.display.detail && (
          <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{row.display.detail}</span>
        )}
      </span>
      <span className="shrink-0 whitespace-nowrap text-right">
        {row.display.amount && (
          <span data-tone={row.display.tone} className={cn("block text-[15px]", AMOUNT_TONE[row.display.tone])}>
            {row.display.amount}
          </span>
        )}
        <span className="mt-0.5 block text-[13px] text-muted-foreground">{formatDateSafe(row.at, "HH:mm", "")}</span>
      </span>
    </>
  );
  const rowClass = "flex w-full min-h-11 items-center gap-3 px-4 py-2.5 text-left sm:px-5";
  if (!onClick) return <div className={rowClass}>{content}</div>;
  return (
    <button
      type="button"
      onClick={() => onClick(row)}
      className={cn(rowClass, "hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset")}
    >
      {content}
    </button>
  );
}

export function DashboardActivityCard({
  onActivityClick,
  className,
}: {
  onActivityClick?: (activity: ActivityFeedItem) => void;
  className?: string;
}) {
  const { rows, isLoading } = useDashboardActivityFeed();
  const groups = groupByDay(rows, (row) => row.at, new Date());

  return (
    <section
      aria-labelledby="dashboard-activity-title"
      className={cn(
        "overflow-hidden pb-2 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm",
        className,
      )}
    >
      <div className="flex items-center justify-between px-4 pt-2.5 pb-2 sm:px-5">
        <h2 id="dashboard-activity-title" className="text-[17px] font-bold text-foreground">
          Recent activity
        </h2>
        <Link href="/activity-log" className="flex min-h-11 items-center text-sm font-semibold text-primary hover:text-primary/80">
          View all
        </Link>
      </div>
      {isLoading && (
        <div className="space-y-3 px-4 py-2 sm:px-5" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      )}
      {!isLoading && rows.length === 0 && (
        <EmptyState icon={Activity} title="No activity yet" description="Sales, returns and stock changes show up here." className="py-8" />
      )}
      {groups.map((group) => (
        <div key={group.label} role="group" aria-label={group.label}>
          <h3 className="border-t border-slate-100 px-4 pt-2.5 pb-1.5 text-xs font-semibold tracking-wider text-muted-foreground dark:border-slate-800 sm:px-5">
            {group.label}
          </h3>
          {group.items.map((row) => (
            <ActivityRow key={`${row.type}-${row.id}`} row={row} onClick={onActivityClick} />
          ))}
        </div>
      ))}
    </section>
  );
}
