"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Package } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { capitalizeWords } from "@/lib/hooks/use-uppercase-display";
import { useSendSyncReport } from "@/lib/hooks/use-send-sync-report";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { stuckCardFingerprint, type StuckCard as StuckCardModel } from "@/lib/utils/sync-activity";
import type { SyncActivityRow } from "@/lib/db/queries/sync-activity";

const FIX_LABELS = new Map([
  ["sign_in", "Sign in"],
  ["app_update", "Open App & updates"],
  ["billing", "Open Billing"],
]);


export function StuckCard({
  card,
  primary,
  loadRows,
  onFix,
  supportText,
}: {
  card: StuckCardModel;
  primary: boolean;
  loadRows: (card: StuckCardModel) => Promise<SyncActivityRow[]>;
  onFix: (card: StuckCardModel) => void;
  supportText: (card: StuckCardModel, rows: SyncActivityRow[]) => string;
}) {
  const [rows, setRows] = useState<SyncActivityRow[] | null>(null);
  const canManageBilling = useHasPermission("manage_billing");
  const report = useSendSyncReport(card.key, stuckCardFingerprint(card));
  const reportBusy = report.status === "sending" || report.throttled;
  const open = rows !== null;
  const detailsId = `sync-card-${card.key.replace(/[^a-z0-9]/gi, "-")}`;

  const toggle = async () => setRows(open ? null : await loadRows(card));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(supportText(card, rows ?? []));
      toast.success("Copied for support.");
    } catch {
      toast.error("Could not copy. Select the text and copy it manually.");
    }
  };

  return (
    <li className="flex gap-4 px-5 py-5 sm:px-6">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
        <Package aria-hidden className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{card.title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{card.body}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {card.fix === "support" ? (
            report.sentAt ? (
              <span className="inline-flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
                <span role="status">Report sent {formatDateSafe(report.sentAt, "dd/MM/yyyy HH:mm", "")}</span>
                <Button variant="link" className="min-h-11 px-2" onClick={() => void report.send()} disabled={reportBusy}>
                  {report.status === "sending" ? "Sending…" : "Send again"}
                </Button>
              </span>
            ) : (
              <Button variant="outline" className="min-h-11" onClick={() => void report.send()} disabled={reportBusy}>
                {report.status === "sending" ? "Sending…" : "Send to support"}
              </Button>
            )
          ) : card.fix === "billing" && !canManageBilling ? (
            <span className="text-sm text-muted-foreground">Ask the owner to upgrade the plan.</span>
          ) : (
            <Button variant={primary ? "default" : "outline"} className="min-h-11" onClick={() => onFix(card)}>
              {FIX_LABELS.get(card.fix)}
            </Button>
          )}
          <Button variant="link" className="min-h-11 px-1" aria-expanded={open} aria-controls={detailsId} onClick={() => void toggle()}>
            {open ? "Hide details" : "Details"}
            {open ? <ChevronUp aria-hidden className="ml-1 h-4 w-4" /> : <ChevronDown aria-hidden className="ml-1 h-4 w-4" />}
          </Button>
        </div>
        {report.status === "offline" && <p className="mt-2 text-sm text-muted-foreground">You&apos;re offline. Send the report when you&apos;re back online.</p>}
        {report.status === "failed" && <p className="mt-2 text-sm text-muted-foreground">The report didn&apos;t send. Try again in a moment.</p>}
        {open && (
          <dl id={detailsId} className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-muted/30 px-4 text-sm dark:divide-slate-800 dark:border-slate-800">
            <div className="grid gap-1 py-2.5 sm:grid-cols-[9rem_1fr]">
              <dt className="text-muted-foreground">First made</dt>
              <dd>{formatDateSafe(card.oldest, "dd/MM/yyyy HH:mm", "unknown")}</dd>
            </div>
            <div className="grid gap-1 py-2.5 sm:grid-cols-[9rem_1fr]">
              <dt className="text-muted-foreground">Changes</dt>
              <dd>
                <ul>
                  {rows.map((row) => (
                    <li key={row.id}>{row.record_name ? capitalizeWords(row.record_name) : row.record_id.slice(0, 8)}</li>
                  ))}
                </ul>
              </dd>
            </div>
            <div className="grid gap-1 py-2.5 sm:grid-cols-[9rem_1fr]">
              <dt className="text-muted-foreground">Reason code</dt>
              <dd className="font-mono">{card.code}</dd>
            </div>
            <div className="grid gap-1 py-2.5 sm:grid-cols-[9rem_1fr]">
              <dt className="text-muted-foreground">Records</dt>
              <dd className="font-mono">{card.tableName} · {card.count} · {card.attempts} attempts</dd>
            </div>
            <div className="py-3">
              <Button variant="outline" className="min-h-11" onClick={() => void copy()}>Copy for support</Button>
            </div>
          </dl>
        )}
      </div>
    </li>
  );
}
