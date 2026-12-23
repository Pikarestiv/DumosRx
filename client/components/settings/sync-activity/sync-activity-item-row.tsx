import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDateSafe, formatDistanceSafe } from "@/lib/utils/date-utils";
import { OPERATION_LABELS, type SyncActivityItem, type SyncItemStatus } from "@/lib/utils/sync-activity";

const STATUS_STYLE: Record<SyncItemStatus, { label: string; className: string }> = {
  pending: { label: "Pending", className: "bg-amber-500/10 text-amber-700 dark:text-amber-300" },
  syncing: { label: "Syncing now", className: "bg-blue-500/10 text-blue-700 dark:text-blue-300" },
  retrying: { label: "Retrying", className: "bg-amber-500/10 text-amber-700 dark:text-amber-300" },
  stuck: { label: "Stuck", className: "bg-destructive/10 text-destructive" },
};

export function SyncActivityItemRow({
  item,
  onRetry,
}: {
  item: SyncActivityItem;
  onRetry: (item: SyncActivityItem) => void;
}) {
  const status = item.blocked
    ? { label: "Blocked", className: STATUS_STYLE.stuck.className }
    : STATUS_STYLE[item.status];

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 sm:px-6">
      <div className="min-w-0 flex-1 basis-60">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-medium">{item.label}</p>
          <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", status.className)}>
            {status.label}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {OPERATION_LABELS.get(item.operation) ?? item.operation}
          {" · queued "}
          <span title={formatDateSafe(item.createdAt, "dd/MM/yyyy HH:mm", "")}>
            {formatDistanceSafe(item.createdAt, "at an unknown time")} ago
          </span>
          {item.attempts > 0 && ` · ${item.attempts} attempt${item.attempts === 1 ? "" : "s"}`}
        </p>
        {item.error && <p className="mt-1 text-xs text-destructive">{item.error}</p>}
        {item.blocked && (
          <p className="mt-1 text-xs text-muted-foreground">
            Retrying will not fix this. Send a diagnostics report to support so they can clear it.
          </p>
        )}
      </div>
      {item.retryable && (
        <Button variant="outline" size="sm" onClick={() => onRetry(item)}>
          <RotateCw className="mr-2 h-3.5 w-3.5" />
          Retry now
        </Button>
      )}
    </li>
  );
}
