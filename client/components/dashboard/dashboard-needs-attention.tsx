"use client";

import Link from "next/link";
import { useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CalendarClock,
  CalendarX,
  ChevronRight,
  CircleCheck,
  CirclePause,
  PackageCheck,
  PackagePlus,
  PackageX,
  ShieldAlert,
  ShoppingBag,
  Timer,
  TrendingDown,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useDashboardAttention, type AttentionKind, type AttentionRow } from "@/lib/hooks/use-dashboard-attention";
import { useOnlineOrdersModal } from "@/lib/store/use-online-orders-modal";
import { cn } from "@/lib/utils";
import { DASHBOARD_CARD } from "./today-stat-card";

const PHONE_ROWS = 3;

const RED = "bg-red-500/10 text-red-700 dark:text-red-400";
const BLUE = "bg-blue-500/10 text-blue-700 dark:text-blue-400";
const AMBER = "bg-amber-500/10 text-amber-700 dark:text-amber-400";

const LOOKS = new Map<AttentionKind, { icon: LucideIcon; tone: string }>([
  ["planExpired", { icon: ShieldAlert, tone: RED }],
  ["planEnding", { icon: Timer, tone: AMBER }],
  ["oversold", { icon: AlertOctagon, tone: RED }],
  ["owed", { icon: PackageCheck, tone: AMBER }],
  ["expired", { icon: CalendarX, tone: RED }],
  ["payablesOverdue", { icon: AlertTriangle, tone: RED }],
  ["payablesDueSoon", { icon: Wallet, tone: AMBER }],
  ["online", { icon: ShoppingBag, tone: BLUE }],
  ["parked", { icon: CirclePause, tone: AMBER }],
  ["outOfStock", { icon: PackageX, tone: AMBER }],
  ["expiring", { icon: CalendarClock, tone: AMBER }],
  ["lowStock", { icon: TrendingDown, tone: AMBER }],
  ["overStock", { icon: PackagePlus, tone: BLUE }],
]);

const ROW = "flex w-full min-h-11 items-center gap-3.5 border-t border-slate-200 px-5 py-3.5 text-left transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none dark:border-slate-800";

function RowBody({ row }: { row: AttentionRow }) {
  const look = LOOKS.get(row.kind) ?? { icon: CircleCheck, tone: BLUE };
  const Icon = look.icon;
  return (
    <>
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", look.tone)}>
        <Icon aria-hidden="true" className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-snug text-foreground">{row.title}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{row.detail}</span>
      </span>
      <span className={cn(buttonVariants({ variant: "outline" }), "hidden h-11 rounded-xl px-4 lg:inline-flex")}>{row.action}</span>
      <ChevronRight aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground lg:hidden" />
    </>
  );
}

function AttentionRowLink({ row, className }: { row: AttentionRow; className: string }) {
  const { onOpen } = useOnlineOrdersModal();
  if (row.href) {
    return (
      <Link href={row.href} className={cn(ROW, className)}>
        <RowBody row={row} />
      </Link>
    );
  }
  return (
    <button type="button" onClick={() => onOpen()} className={cn(ROW, className)}>
      <RowBody row={row} />
    </button>
  );
}

function Header({ title, count }: { title: string; count?: number }) {
  return (
    <div className="flex items-center gap-2.5 px-5 py-4">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      {!!count && (
        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">{count}</span>
      )}
    </div>
  );
}

export function DashboardNeedsAttention({ scope, className }: { scope: "store" | "own"; className?: string }) {
  const { rows, loading } = useDashboardAttention(scope);
  const [expanded, setExpanded] = useState(false);
  const title = scope === "store" ? "Needs attention" : "To do";

  if (scope === "own" && rows.length === 0) return null;

  const hidden = rows.length - PHONE_ROWS;
  return (
    <section aria-label={title} className={cn(DASHBOARD_CARD, "overflow-hidden", className)}>
      <Header title={title} count={rows.length} />
      {loading && rows.length === 0 ? (
        <div className="border-t border-slate-200 px-5 py-4 dark:border-slate-800">
          <Skeleton className="h-10 w-full" />
        </div>
      ) : rows.length === 0 ? (
        <div className="flex items-center gap-3.5 border-t border-slate-200 px-5 py-4 dark:border-slate-800">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
            <CircleCheck aria-hidden="true" className="h-5 w-5" />
          </span>
          <span>
            <span className="block text-[15px] font-semibold text-foreground">Nothing needs you right now</span>
            <span className="block text-[13px] text-muted-foreground">We&apos;ll list expired stock, orders and items running out here.</span>
          </span>
        </div>
      ) : (
        <>
          {rows.map((row, index) => (
            <AttentionRowLink key={row.kind} row={row} className={index >= PHONE_ROWS && !expanded ? "hidden lg:flex" : ""} />
          ))}
          {hidden > 0 && !expanded && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="flex min-h-11 w-full items-center justify-center border-t border-slate-200 px-5 py-3 text-sm font-semibold text-primary dark:border-slate-800 lg:hidden"
            >
              Show {hidden} more
            </button>
          )}
        </>
      )}
    </section>
  );
}
