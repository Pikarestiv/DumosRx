"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Download, RefreshCw } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { TablePagination } from "@/components/ui/table-pagination";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { buildBlobFromRows } from "@/lib/utils/spreadsheet-io";
import { downloadBlob } from "@/lib/utils/download-blob";
import { buildImportReportFilename, planToReportRows } from "@/lib/product-import/import-report";
import type { PreviousImportRun } from "@/lib/db/queries/product-import";
import type { ImportPlan, PlanLine } from "@/lib/product-import/types";
import { ImportPreviewTable } from "./import-preview-table";
import { ImportPreviewCards } from "./import-preview-cards";

type FilterTab =
  | "all"
  | "create"
  | "update"
  | "no_change"
  | "review"
  | "conflict"
  | "skipped"
  | "product_only"
  | "invalid";

interface ImportPreviewStepProps {
  plan: ImportPlan;
  totalRows: number;
  loadingIndex?: boolean;
  syncingNow?: boolean;
  updateStockForMatched: boolean;
  syncStale: boolean;
  previousRun: PreviousImportRun | null;
  onSyncNow?: () => void;
  onToggleLine: (lineKey: string) => void;
  onToggleRow: (sheetRow: number) => void;
  onToggleCopy: (sheetRow: number) => void;
  onFieldChoice: (lineKey: string, field: string, value: unknown) => void;
  onToggleSuggestion: (lineKey: string) => void;
  onBack: () => void;
  onConfirmImport: () => void;
}

const MOSTLY_COPIES_RATIO = 0.5;
const DEFAULT_PAGE_SIZE = 50;
const PAGE_SIZE_OPTIONS = [50, 100, 200, 500, 1000, 2000, 3000];
const LARGE_PAGE_WARNING_THRESHOLD = 500;

const needsReview = (line: PlanLine) =>
  line.conflicts.length > 0 ||
  line.notices.length > 0 ||
  line.suggestion !== null;

export function ImportPreviewStep({
  plan,
  totalRows,
  loadingIndex = false,
  syncingNow = false,
  updateStockForMatched,
  syncStale,
  previousRun,
  onSyncNow,
  onToggleLine,
  onToggleRow,
  onToggleCopy,
  onFieldChoice,
  onToggleSuggestion,
  onBack,
  onConfirmImport,
}: ImportPreviewStepProps) {
  const [tab, setTab] = useState<FilterTab>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const reviewLines = useMemo(() => plan.lines.filter(needsReview), [plan.lines]);
  const productOnlyLines = useMemo(
    () => plan.lines.filter((l) => l.action === "create" && l.batches.length === 0),
    [plan.lines],
  );

  const filteredLines = useMemo(() => {
    switch (tab) {
      case "create":
        return plan.lines.filter((l) => l.action === "create");
      case "update":
        return plan.lines.filter((l) => l.action === "update");
      case "no_change":
        return plan.lines.filter((l) => l.action === "no_change");
      case "review":
        return reviewLines;
      case "conflict":
        return plan.lines.filter((l) => l.action === "conflict");
      case "product_only":
        return productOnlyLines;
      default:
        return plan.lines;
    }
  }, [tab, plan.lines, reviewLines, productOnlyLines]);

  const totalPages = Math.max(1, Math.ceil(filteredLines.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedLines = filteredLines.slice((safePage - 1) * pageSize, safePage * pageSize);

  const exactCopyCount = plan.skipped.filter((s) => s.reason === "exact_copy").length;
  const mostlyCopies = totalRows > 0 && exactCopyCount / totalRows >= MOSTLY_COPIES_RATIO;
  const recountCount = updateStockForMatched
    ? plan.lines.filter((l) => l.included && l.action === "update" && l.recountTarget !== null).length
    : 0;
  const needsConfirmation = mostlyCopies || previousRun !== null || recountCount > 0;

  const handleDownloadPreview = async () => {
    const { headers, rows } = planToReportRows(plan);
    const blob = await buildBlobFromRows(headers, rows, "csv", "Preview");
    downloadBlob(blob, buildImportReportFilename("preview"));
  };

  const handleImportButtonClick = () => {
    if (needsConfirmation) {
      setConfirmOpen(true);
      return;
    }
    onConfirmImport();
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-2.5">
      {syncStale && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Sync first so you match against the latest catalog</span>
          </div>
          {onSyncNow && (
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" disabled={syncingNow} onClick={onSyncNow}>
              <RefreshCw className={`h-3 w-3 mr-1${syncingNow ? " animate-spin" : ""}`} />
              {syncingNow ? "Syncing..." : "Sync now"}
            </Button>
          )}
        </div>
      )}

      {previousRun && (
        <div className="flex items-center gap-2 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            This file was imported on {formatDateSafe(previousRun.createdAt, "dd/MM/yyyy HH:mm", "unknown time")} on {previousRun.deviceLabel}
          </span>
        </div>
      )}

      <div
        role="status"
        aria-live="polite"
        className="text-xs font-medium text-muted-foreground bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-3 py-2"
      >
        {plan.counts.create} products to create · {plan.counts.update} to update · {plan.counts.noChange} unchanged · {plan.counts.batches} batches · {plan.counts.skipped} skipped · {reviewLines.length} need review · {plan.counts.conflict} conflicts
      </div>

      {plan.counts.conflict > 0 && (
        <div
          id="import-blocking-conflicts"
          role="alert"
          className="flex items-center gap-2 rounded-2xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-800 dark:text-red-200"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Resolve or exclude {plan.counts.conflict} conflicts to continue</span>
        </div>
      )}

      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v as FilterTab);
          setPage(1);
        }}
      >
        <TabsList className="flex flex-wrap h-auto gap-1 justify-start">
          <TabsTrigger value="all">All ({plan.lines.length})</TabsTrigger>
          <TabsTrigger value="create">Create ({plan.counts.create})</TabsTrigger>
          <TabsTrigger value="update">Update ({plan.counts.update})</TabsTrigger>
          <TabsTrigger value="no_change">No change ({plan.counts.noChange})</TabsTrigger>
          <TabsTrigger value="review">Needs review ({reviewLines.length})</TabsTrigger>
          <TabsTrigger value="conflict">Conflicts ({plan.counts.conflict})</TabsTrigger>
          <TabsTrigger value="skipped">Skipped ({plan.counts.skipped})</TabsTrigger>
          <TabsTrigger value="product_only">Product only ({productOnlyLines.length})</TabsTrigger>
          <TabsTrigger value="invalid">Invalid cells ({plan.counts.invalidCells})</TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === "skipped" ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-3 flex flex-col gap-2 max-h-80 overflow-y-auto text-xs">
          {plan.skipped.length === 0 ? (
            <span className="text-muted-foreground">No skipped rows.</span>
          ) : (
            plan.skipped.map((s) => (
              <div key={`${s.sheetRow}-${s.reason}`} className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <span>Row {s.sheetRow}: {s.reason}</span>
                {(s.reason === "exact_copy" || s.reason === "excluded") && (
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <Checkbox
                      aria-label={`Re-include skipped row ${s.sheetRow}`}
                      checked={false}
                      onCheckedChange={() => (s.reason === "exact_copy" ? onToggleCopy(s.sheetRow) : onToggleRow(s.sheetRow))}
                    />
                    <span>Include anyway</span>
                  </label>
                )}
              </div>
            ))
          )}
        </div>
      ) : tab === "invalid" ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-3 flex flex-col gap-2 max-h-80 overflow-y-auto text-xs">
          {plan.cellIssues.length === 0 ? (
            <span className="text-muted-foreground">No invalid cells detected.</span>
          ) : (
            plan.cellIssues.map((issue, idx) => (
              <div key={`${issue.sheetRow}-${issue.field}-${idx}`} className="py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                Row {issue.sheetRow} ({issue.field}): {issue.message}
              </div>
            ))
          )}
        </div>
      ) : (
        <>
          <div className="flex-1 min-h-[180px] max-h-[min(460px,52vh)] overflow-y-auto contain-layout">
            <ImportPreviewTable
              lines={pagedLines}
              onToggleLine={onToggleLine}
              onToggleRow={onToggleRow}
              onFieldChoice={onFieldChoice}
              onToggleSuggestion={onToggleSuggestion}
            />
            <ImportPreviewCards
              lines={pagedLines}
              onToggleLine={onToggleLine}
              onToggleRow={onToggleRow}
              onFieldChoice={onFieldChoice}
              onToggleSuggestion={onToggleSuggestion}
            />
          </div>
          {pageSize >= LARGE_PAGE_WARNING_THRESHOLD && filteredLines.length > DEFAULT_PAGE_SIZE && (
            <div
              role="note"
              className="flex items-center gap-2 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Showing {pageSize} rows at once may slow down this device while scrolling or editing conflicts.
              </span>
            </div>
          )}
          {filteredLines.length > DEFAULT_PAGE_SIZE && (
            <TablePagination
              page={safePage}
              totalPages={totalPages}
              totalItems={filteredLines.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setPage(1);
              }}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
            />
          )}
        </>
      )}

      <p className="text-xs text-muted-foreground">
        Uploading to the cloud can take a few minutes; keep DumosRx open.
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => void handleDownloadPreview()}>
          <Download className="h-3.5 w-3.5 mr-1.5" />
          Download preview (CSV)
        </Button>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onBack}>
            Back
          </Button>
          <Button
            type="button"
            disabled={loadingIndex || plan.counts.conflict > 0}
            aria-describedby={plan.counts.conflict > 0 ? "import-blocking-conflicts" : undefined}
            onClick={handleImportButtonClick}
          >
            {loadingIndex ? "Loading catalog..." : "Import"}
          </Button>
        </div>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm import</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="flex flex-col gap-2 text-sm">
                {mostlyCopies && (
                  <p>Over half of the rows ({exactCopyCount} of {totalRows}) are exact copies and will be skipped.</p>
                )}
                {previousRun && (
                  <p>
                    This file was already imported on{" "}
                    {formatDateSafe(previousRun.createdAt, "dd/MM/yyyy HH:mm", "unknown time")} on{" "}
                    {previousRun.deviceLabel}.
                  </p>
                )}
                {recountCount > 0 && (
                  <p>{recountCount} existing product(s) will be recounted to match the quantities in this file.</p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmOpen(false);
                onConfirmImport();
              }}
            >
              Continue import
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
