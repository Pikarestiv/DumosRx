import { AlertTriangle } from "lucide-react";
import type { AuditItem } from "./stock-audits";

interface AuditSyncConflictNoticeProps {
  item: AuditItem;
  blindCount: boolean;
  onConfirm: () => void;
}

export function AuditSyncConflictNotice({ item, blindCount, onConfirm }: AuditSyncConflictNoticeProps) {
  return (
    <div
      role="status"
      aria-label={`Stock changed during sync for ${item.name}`}
      className="mt-1 flex flex-col gap-1 rounded-md border border-amber-300 bg-amber-500/10 px-2 py-1.5 text-[11px] leading-tight text-amber-800 dark:text-amber-300"
    >
      <span className="flex items-center gap-1 font-semibold">
        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
        Stock changed during sync, confirm your count
      </span>
      <span>
        You counted {item.countedQty}
        {blindCount ? "" : ` · system now ${item.systemQty}`}
      </span>
      <button
        type="button"
        onClick={onConfirm}
        aria-label={`Confirm count for ${item.name}`}
        className="self-start rounded border border-amber-400 bg-background px-2 py-0.5 font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Confirm
      </button>
    </div>
  );
}

export function AuditSyncConflictSummary({ conflicts }: { conflicts: AuditItem[] }) {
  if (conflicts.length === 0) return null;
  const names = conflicts.slice(0, 3).map((i) => i.name).join(", ");
  const extra = conflicts.length > 3 ? ` +${conflicts.length - 3} more` : "";
  return (
    <p className="mb-2 text-center text-[12px] text-amber-700 dark:text-amber-300">
      Confirm {conflicts.length} {conflicts.length === 1 ? "row" : "rows"} whose stock changed during sync before reviewing: {names}
      {extra}
    </p>
  );
}
