"use client";

import { AlertTriangle, CheckCircle2, Download, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildBlobFromRows } from "@/lib/utils/spreadsheet-io";
import { downloadBlob } from "@/lib/utils/download-blob";
import { buildImportReportFilename, resultToReportRows } from "@/lib/product-import/import-report";
import type { ImportPlan, ImportRunResult } from "@/lib/product-import/types";

interface ImportResultStepProps {
  plan: ImportPlan;
  result: ImportRunResult;
  updateStockForMatched: boolean;
  onRetryRecounts: () => void;
  onDone: () => void;
}

export function ImportResultStep({
  plan,
  result,
  updateStockForMatched,
  onRetryRecounts,
  onDone,
}: ImportResultStepProps) {
  const failedRecounts = (result.recountOutcomes ?? []).filter((o) => o.status === "failed");

  const handleDownloadReport = async () => {
    const { headers, rows } = resultToReportRows(plan, result);
    const blob = await buildBlobFromRows(headers, rows, "csv", "Import Report");
    downloadBlob(blob, buildImportReportFilename("report"));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-medium">
        <CheckCircle2 className="h-5 w-5 shrink-0" />
        <span>Products imported</span>
      </div>
      <p className="text-sm">
        <strong>{result.created}</strong> product(s) created,{" "}
        <strong>{result.updated}</strong> updated,{" "}
        <strong>{result.unchanged ?? 0}</strong> unchanged,{" "}
        <strong>{result.skipped.length}</strong> skipped
        {result.additionalBatches ? (
          <>
            , <strong>{result.additionalBatches}</strong> extra batch(es) added
          </>
        ) : null}
        {updateStockForMatched && (
          <>
            , <strong>{result.stockAdjusted}</strong> stock count(s) adjusted
          </>
        )}
        .
      </p>

      <p className="text-xs text-muted-foreground">
        Saved on this device. Syncing to the cloud in the background; this can take a few minutes, so keep DumosRx open.
      </p>

      {failedRecounts.length > 0 && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 flex flex-col gap-2 text-xs">
          <div className="flex items-center gap-2 font-medium text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{failedRecounts.length} recount(s) failed after products were saved</span>
          </div>
          {failedRecounts.map((f) => (
            <div key={f.productId} className="text-amber-800 dark:text-amber-300">
              {f.productName}: {f.reason ?? "Failed"}
            </div>
          ))}
          <div>
            <Button type="button" variant="outline" size="sm" onClick={onRetryRecounts}>
              <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
              Retry failed recounts
            </Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => void handleDownloadReport()}>
          <Download className="h-3.5 w-3.5 mr-1.5" />
          Download import report (CSV)
        </Button>
        <Button type="button" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}
