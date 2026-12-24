import { Archive, FlaskConical, Store as StoreIcon } from "lucide-react";
import { adminStoreDetailPath } from "@/lib/admin-routes";
import { cn } from "@/lib/utils";
import { lastSyncLines, planLines, TONE_CLASSES, type ToneLine } from "@/lib/admin/store-row-format";
import type { AdminStoreSummary } from "@/lib/types/admin";

const SUB = "text-sm text-slate-500 dark:text-slate-400";

export function ToneText({ line, className }: { line: ToneLine | null; className?: string }) {
  if (!line) return null;
  return <span className={cn("block text-sm", TONE_CLASSES.get(line.tone), className)}>{line.text}</span>;
}

export function StoreNameLink({ row, onOpen }: { row: AdminStoreSummary; onOpen: () => void }) {
  return (
    <a
      href={adminStoreDetailPath(row.id)}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onOpen();
      }}
      className="font-semibold text-slate-900 rounded-sm hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-100 dark:hover:text-indigo-400"
    >
      {row.name}
    </a>
  );
}

export function StoreFlags({ row }: { row: AdminStoreSummary }) {
  return (
    <>
      {row.is_demo && (
        <span className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2 py-0.5 text-xs font-semibold text-purple-800 dark:bg-purple-950 dark:text-purple-300">
          <FlaskConical className="h-3 w-3" aria-hidden />
          Test store
        </span>
      )}
      {row.is_archived && (
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          <Archive className="h-3 w-3" aria-hidden />
          Archived
        </span>
      )}
    </>
  );
}

export function StoreCell({ row, onOpen }: { row: AdminStoreSummary; onOpen: () => void }) {
  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center gap-2">
        <StoreNameLink row={row} onOpen={onOpen} />
        <StoreFlags row={row} />
      </div>
      {row.location && <span className={SUB}>{row.location}</span>}
      <span className={cn(SUB, "xl:hidden")}>{[row.owner, row.owner_phone].filter(Boolean).join(" · ")}</span>
    </div>
  );
}

export function OwnerCell({ row }: { row: AdminStoreSummary }) {
  return (
    <div className="flex flex-col">
      <span className="text-slate-900 dark:text-slate-100">{row.owner}</span>
      {row.owner_phone && <span className={SUB}>{row.owner_phone}</span>}
    </div>
  );
}

export function FigureCell({ amount, detail }: { amount: string; detail: string | null }) {
  return (
    <div className="flex flex-col items-end">
      <span className={cn("font-semibold tabular-nums", detail ? "text-slate-900 dark:text-white" : "text-slate-500 dark:text-slate-400")}>{amount}</span>
      {detail && <span className={cn(SUB, "tabular-nums")}>{detail}</span>}
    </div>
  );
}

export function LastSyncCell({ row, now }: { row: AdminStoreSummary; now: Date }) {
  const { primary, secondary } = lastSyncLines(row, now);
  return (
    <div className="flex flex-col">
      <span className="text-slate-900 dark:text-slate-100">{primary}</span>
      <ToneText line={secondary} />
    </div>
  );
}

export function PlanCell({ row, now }: { row: AdminStoreSummary; now: Date }) {
  const { name, detail } = planLines(row, now);
  return (
    <div className="flex flex-col">
      <span className="text-slate-900 dark:text-slate-100">{name}</span>
      <ToneText line={detail} />
    </div>
  );
}

export function StoreListEmpty() {
  return (
    <div className="flex flex-col items-center gap-2 py-20 text-center">
      <StoreIcon className="h-10 w-10 text-slate-300 dark:text-slate-700" aria-hidden />
      <p className="font-semibold text-slate-900 dark:text-white">No stores match these filters</p>
      <p className="text-sm text-slate-500 dark:text-slate-400">Clear a filter or change the search.</p>
    </div>
  );
}
