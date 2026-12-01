import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Loader2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { PreAuditSync } from "@/lib/hooks/use-pre-audit-sync";
import type { AuditSyncSummary } from "./audit-sync-diff";

interface AuditPresyncPanelProps {
  presync: PreAuditSync;
  isReadOnly?: boolean;
  syncSummary?: AuditSyncSummary | null;
  onDismissSyncSummary?: () => void;
}

export function AuditPresyncPanel({
  presync,
  isReadOnly = false,
  syncSummary = null,
  onDismissSyncSummary,
}: AuditPresyncPanelProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (presync.state === "syncing") {
    return (
      <div
        role="status"
        className="mb-4 flex items-center gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-[12.5px] text-foreground"
      >
        <Loader2
          className="h-4 w-4 shrink-0 animate-spin text-primary"
          aria-hidden="true"
        />
        <span>
          Syncing the latest stock in the background. You can browse and count
          immediately, and we&apos;ll show any updates once finished.
        </span>
      </div>
    );
  }

  if (presync.state === "stale") {
    return (
      <div
        role="note"
        className="mb-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[12.5px] text-amber-800 dark:text-amber-400"
      >
        <CloudOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          This till couldn&apos;t refresh from the cloud, so counts are measured
          against stock as of its last sync. Sales made on other tills since
          then are not included.
        </span>
      </div>
    );
  }

  if (presync.state === "ready") {
    if (!presync.notice && !syncSummary) return null;
    return (
      <div className="space-y-2.5 mb-4">
        {syncSummary && (
          <div
            role="status"
            className={`flex items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px] ${
              syncSummary.totalChanges > 0
                ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-300"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-300"
            }`}
          >
            <div className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{syncSummary.message}</span>
            </div>
            {onDismissSyncSummary && (
              <button
                type="button"
                aria-label="Dismiss sync summary"
                onClick={onDismissSyncSummary}
                className="shrink-0 rounded-md p-0.5 opacity-70 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {presync.notice && (
          <div
            role="note"
            className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[12.5px] text-amber-800 dark:text-amber-400"
          >
            <CloudOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{presync.notice}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-destructive"
          aria-hidden="true"
        />
        <div>
          <div className="text-[13.5px] font-semibold">
            Couldn&apos;t sync the latest stock
          </div>
          <div className="text-[12px] text-muted-foreground">
            {presync.error ?? "Sync failed."} Counting now would measure against
            this till&apos;s last sync.
          </div>
        </div>
      </div>
      <div className="flex gap-2 shrink-0">
        <Button size="sm" onClick={presync.retry}>
          Retry
        </Button>
        {!isReadOnly && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setConfirmOpen(true)}
          >
            Count anyway
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Count without the latest stock?"
        description="This till could not get the latest stock from the cloud. Each count is recorded as the difference from what this till believes is on hand, so any sale or delivery made on another till since its last sync will make that difference wrong, and the correction posted to stock will be wrong by the same amount."
        confirmLabel="Count anyway"
        cancelLabel="Go back"
        onConfirm={() => {
          setConfirmOpen(false);
          presync.countAnyway();
        }}
      />
    </div>
  );
}
