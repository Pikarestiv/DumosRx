"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { RotateCcw, Undo2 } from "lucide-react";
import { ResponsiveModal, ResponsiveModalBody } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/lib/context/auth-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { formatDateSafe } from "@/lib/utils/date-utils";
import {
  listImportRuns,
  retryImportRecounts,
  undoImportRun,
  type ImportRunSummary,
} from "@/lib/db/queries/product-import-runs";

interface ImportHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged?: () => void;
}

export function ImportHistoryDialog({
  open,
  onOpenChange,
  onChanged,
}: ImportHistoryDialogProps) {
  const [runs, setRuns] = useState<ImportRunSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [pendingUndo, setPendingUndo] = useState<ImportRunSummary | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { user } = useAuth();
  const canImport = useHasPermission("manage_products");
  const canDelete = useHasPermission("delete_products");
  const canUndo = canImport && canDelete;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRuns(await listImportRuns());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const handleConfirmUndo = async () => {
    if (!pendingUndo || !canUndo) return;
    const run = pendingUndo;
    setPendingUndo(null);
    setBusyId(run.runId);
    try {
      const res = await undoImportRun(run.runId, user?.id ?? null);
      toast.success(
        `Removed ${res.batchesRemoved} batch(es) and ${res.productsRemoved} product(s).` +
          (res.keptBatches.length > 0 ? ` ${res.keptBatches.length} batch(es) kept (stock already moved).` : ""),
      );
      await load();
      onChanged?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to undo import run");
    } finally {
      setBusyId(null);
    }
  };

  const handleRetryRecounts = async (runId: string) => {
    if (!canImport) return;
    setBusyId(runId);
    try {
      const outcomes = await retryImportRecounts(runId, user?.id ?? null);
      const done = outcomes.filter((o) => o.status === "done").length;
      const skipped = outcomes.filter((o) => o.status === "skipped").length;
      toast.success(
        `Retried recounts: ${done} succeeded` +
          (skipped > 0 ? `, ${skipped} skipped (stock changed since import).` : "."),
      );
      await load();
      onChanged?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to retry recounts");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <ResponsiveModal
        open={open}
        onOpenChange={onOpenChange}
        title="Import history"
        description="Recent spreadsheet imports for this store."
        className="sm:max-w-3xl"
      >
        <ResponsiveModalBody className="p-4 flex flex-col gap-3 max-h-[70vh]">
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading import history...</p>
          ) : runs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No imports recorded yet.</p>
          ) : (
            runs.map((run) => (
              <div
                key={run.runId}
                className="p-3 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex flex-col gap-1 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm text-foreground">
                      {run.fileName || "Spreadsheet import"}
                    </span>
                    {run.undone && <Badge variant="secondary">Undone</Badge>}
                  </div>
                  <div className="text-muted-foreground">
                    {formatDateSafe(run.createdAt, "dd/MM/yyyy HH:mm", "Unknown date")} · {run.userName} · {run.deviceLabel}
                  </div>
                  <div className="text-muted-foreground">
                    {run.created} created · {run.updated} updated · {run.batches} batches · {run.skipped} skipped · {run.recounted} recounted
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {run.hasFailedRecounts && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busyId === run.runId}
                      onClick={() => void handleRetryRecounts(run.runId)}
                    >
                      <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                      Retry failed recounts
                    </Button>
                  )}
                  {canUndo && !run.undone && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busyId === run.runId}
                      onClick={() => setPendingUndo(run)}
                    >
                      <Undo2 className="h-3.5 w-3.5 mr-1.5" />
                      Undo imported stock and new products
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </ResponsiveModalBody>
      </ResponsiveModal>

      <AlertDialog open={Boolean(pendingUndo)} onOpenChange={(v) => { if (!v) setPendingUndo(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Undo imported stock and new products?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="flex flex-col gap-2 text-sm">
                <p>
                  Only untouched imported batches (with no sales, adjustments, or transfers since the import) and their new products will be removed. Any batch with subsequent stock movements is kept at its current stock.
                </p>
                <p>
                  Field updates to existing products, recount adjustments, and newly created categories or suppliers are not reversed (see Activity Log for previous values).
                </p>
                <p className="font-medium text-amber-700 dark:text-amber-400">
                  Make sure every other till and device has synced first. Sales they have not uploaded yet can't be seen here, so a batch they sold from could be removed.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleConfirmUndo()}>
              Confirm undo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
