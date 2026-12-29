"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useBranchesToday } from "@/lib/hooks/use-branches-today";
import { cn, formatCurrency, pluralize } from "@/lib/utils";
import { combinedTotal, shownBranchRows, type BranchRow } from "@/lib/utils/branches-today";
import { formatDateSafe, formatDistanceSafe } from "@/lib/utils/date-utils";

const STAMP = "dd/MM/yyyy HH:mm";

function SyncedAt({ at }: { at: string | null }) {
  if (!at) return <>Not synced yet</>;
  const absolute = formatDateSafe(at, STAMP, "");
  return (
    <time dateTime={at} title={absolute}>
      Synced {formatDistanceSafe(at)} ago<span className="sr-only">, {absolute}</span>
    </time>
  );
}

function RowDetail({ row, isLoading, offline }: { row: BranchRow; isLoading: boolean; offline: boolean }) {
  if (row.figures) {
    const sales = `${row.figures.count.toLocaleString()} ${pluralize(row.figures.count, "sale")}`;
    return (
      <>
        {sales} · {row.isCurrent ? "up to now" : <SyncedAt at={row.lastSyncAt} />}
      </>
    );
  }
  if (isLoading || row.isCurrent) return <Skeleton className="h-3.5 w-28" aria-hidden="true" />;
  return <>{offline ? "Needs a connection" : "Figures not available"}</>;
}

function BranchRowItem({ row, isLoading, offline }: { row: BranchRow; isLoading: boolean; offline: boolean }) {
  const pending = !row.figures && (isLoading || row.isCurrent);
  return (
    <li
      className={cn(
        "flex min-h-11 items-center gap-3 border-t border-slate-100 px-4 py-3 dark:border-slate-800 sm:px-5",
        row.isCurrent && "bg-primary/5",
      )}
      aria-current={row.isCurrent ? "true" : undefined}
      aria-busy={pending || undefined}
    >
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-[15px] font-semibold leading-snug text-foreground">
          <span className="min-w-0 break-words">{row.name}</span>
          {row.isCurrent && <span className="text-xs font-semibold text-primary">This branch</span>}
        </p>
        <div className="mt-0.5 text-[13px] leading-normal text-muted-foreground">
          <RowDetail row={row} isLoading={isLoading} offline={offline} />
        </div>
      </div>
      {row.figures ? (
        <span className="shrink-0 text-[15px] font-semibold text-foreground">
          {formatCurrency(row.figures.total, row.currency)}
        </span>
      ) : pending ? (
        <Skeleton className="h-4 w-16 shrink-0" aria-hidden="true" />
      ) : (
        <span className="shrink-0 text-[15px] font-semibold text-muted-foreground">
          <span aria-hidden="true">–</span>
          <span className="sr-only">No figure</span>
        </span>
      )}
    </li>
  );
}

export function DashboardBranchesToday({ className }: { className?: string }) {
  const { visible, rows, isLoading, isStale, offline, fetchedAt } = useBranchesToday();
  const [allOpen, setAllOpen] = useState(false);

  if (!visible) return null;

  const shown = shownBranchRows(rows);
  const total = combinedTotal(rows);
  const stamp = fetchedAt ? formatDateSafe(fetchedAt, STAMP, "") : "";

  return (
    <section
      aria-labelledby="dashboard-branches-title"
      className={cn(
        "overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900",
        className,
      )}
    >
      <div className="flex items-baseline justify-between gap-3 px-4 pb-3 pt-4 sm:px-5">
        <h2 id="dashboard-branches-title" className="text-[17px] font-bold text-foreground">
          Branches today
        </h2>
        {total && (
          <span className="text-[15px] font-bold text-foreground">{formatCurrency(total.total, total.currency)}</span>
        )}
      </div>
      <ul>
        {shown.map((row) => (
          <BranchRowItem key={row.id} row={row} isLoading={isLoading} offline={offline} />
        ))}
      </ul>
      {rows.length > shown.length && (
        <button
          type="button"
          onClick={() => setAllOpen(true)}
          className="flex w-full min-h-11 items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-left text-sm font-semibold text-primary hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:border-slate-800 sm:px-5"
        >
          See all {rows.length} branches
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>
      )}
      {isStale && stamp && (
        <p className="border-t border-slate-100 px-4 py-2.5 text-[13px] text-muted-foreground dark:border-slate-800 sm:px-5">
          Last updated {stamp}
        </p>
      )}
      <Dialog open={allOpen} onOpenChange={setAllOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-0 dark:border-slate-800 dark:bg-slate-900 sm:max-w-[460px]">
          <DialogHeader className="px-4 pt-5 text-left sm:px-5">
            <DialogTitle className="text-[17px] font-bold text-foreground">All branches today</DialogTitle>
            <DialogDescription className="text-[13px] text-muted-foreground">
              {isStale && stamp ? `Last updated ${stamp}` : `${rows.length} branches`}
            </DialogDescription>
          </DialogHeader>
          <ul className="pb-2">
            {rows.map((row) => (
              <BranchRowItem key={row.id} row={row} isLoading={isLoading} offline={offline} />
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </section>
  );
}
