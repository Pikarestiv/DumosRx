"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useStoreSyncFailures } from "@/lib/api/admin-hooks-sync";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import { copyToClipboard, refusalErrorText } from "@/lib/admin/sync-copy-error";
import { syncReasonName } from "@/lib/admin/sync-reasons";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { cn } from "@/lib/utils";
import { DeviceIdValue } from "./store-detail-primitives";

interface SyncRefusalsDialogProps {
  storeId: string;
  reason: string | null;
  onOpenChange: (open: boolean) => void;
}

export function SyncRefusalsDialog({ storeId, reason, onOpenChange }: SyncRefusalsDialogProps) {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError } = useStoreSyncFailures(storeId, reason, page);
  const rows = data?.failures.data ?? [];
  const meta = data?.failures.meta;

  return (
    <Dialog open={reason !== null} onOpenChange={onOpenChange}>
      <DialogContent className={cn("max-h-[85dvh] overflow-y-auto bg-background/95 backdrop-blur-sm border shadow-sm sm:max-w-2xl", MOBILE_SHEET_DIALOG)}>
        <DialogHeader>
          <DialogTitle className="font-serif">{reason ? syncReasonName(reason) : ""}</DialogTitle>
          <DialogDescription>
            <span className="block font-mono">{reason}</span>
            All recorded refusals with this reason, newest first, not only the last 7 days.
          </DialogDescription>
        </DialogHeader>
        {isError && <p className="text-slate-600 dark:text-slate-400">These refusals are unavailable right now. Try again later.</p>}
        {isLoading && !data && <p className="text-slate-500 dark:text-slate-400">Loading…</p>}
        {!isLoading && !isError && rows.length === 0 && <p className="text-slate-600 dark:text-slate-400">No refusals with this reason.</p>}
        <ul aria-label="Refusals" className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-0.5 text-sm">
                <p className="break-all font-mono text-slate-900 dark:text-slate-100">{[row.table_name, row.record_id].filter(Boolean).join(" · ")}</p>
                <p className="text-slate-500 dark:text-slate-400">
                  {[row.operation, formatDateSafe(row.created_at, "dd/MM/yyyy HH:mm", ""), row.app_version ? `v${row.app_version}` : null].filter(Boolean).join(" · ")}
                </p>
                {row.device_id && (
                  <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                    <DeviceIdValue deviceId={row.device_id} deviceLabel={row.device_label ?? "Unnamed device"} />
                  </p>
                )}
              </div>
              <Button variant="outline" className="h-11 shrink-0 rounded-xl sm:h-9" onClick={() => void copyToClipboard(refusalErrorText(row))}>
                <Copy className="mr-2 h-4 w-4" aria-hidden />
                Copy error
              </Button>
            </li>
          ))}
        </ul>
        {meta && meta.last_page > 1 && (
          <div className="flex items-center justify-between gap-3">
            <Button variant="outline" className="h-11 rounded-xl" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <span className="text-sm text-slate-500 dark:text-slate-400">{`Page ${meta.current_page} of ${meta.last_page}`}</span>
            <Button variant="outline" className="h-11 rounded-xl" disabled={page >= meta.last_page} onClick={() => setPage(page + 1)}>
              Next
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
