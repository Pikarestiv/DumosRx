"use client";

import { useState } from "react";
import { AlertTriangle, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { describeCatalogFilters, type CatalogExportFormat } from "@/lib/catalog-export";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import type { CatalogFilters } from "@/lib/types/admin-catalog";
import { useCatalogExport } from "./use-catalog-export";

export const BROWSER_BUILD_NOTE = "CSV is built in your browser like XLSX; keep the tab open until it finishes.";

export const XLSX_COMFORT_ROWS = 20000;

export const LARGE_XLSX_NOTE = "More than 20,000 products match, so the file has at least that many rows. XLSX needs a lot of browser memory at this size; CSV is faster.";

export const EXPORT_WARNING = "Prices and store names are your clients' commercial data. Don't share this file outside DumosRx.";

const FORMATS: ReadonlyArray<{ value: CatalogExportFormat; label: string }> = [
  { value: "csv", label: "CSV" },
  { value: "xlsx", label: "XLSX (Excel)" },
];

interface ExportDialogProps {
  filters: CatalogFilters;
  total: number | undefined;
}

export function CatalogExportButton({ filters, total }: ExportDialogProps) {
  const canExport = checkIsSuperAdmin(useAdminAuthStore((state) => state.user?.role));
  const [open, setOpen] = useState(false);
  if (!canExport) return null;

  return (
    <>
      <Button variant="outline" className="sm:ml-auto" onClick={() => setOpen(true)}>
        <Download className="mr-1 h-4 w-4" />
        Export
      </Button>
      {open && <ExportDialog filters={filters} total={total} onClose={() => setOpen(false)} />}
    </>
  );
}

function ExportDialog({ filters, total, onClose }: ExportDialogProps & { onClose: () => void }) {
  const exporter = useCatalogExport();
  const [format, setFormat] = useState<CatalogExportFormat>("csv");
  const [includePriceStats, setIncludePriceStats] = useState(false);
  const [includeStoreNames, setIncludeStoreNames] = useState(false);
  const { progress } = exporter;
  const percent = progress?.total ? Math.min(100, Math.round((progress.fetched / progress.total) * 100)) : 0;

  const close = () => {
    exporter.cancel();
    onClose();
  };
  const run = async () => {
    if (await exporter.start(filters, { format, includePriceStats, includeStoreNames })) onClose();
  };

  return (
    <Dialog open onOpenChange={(next) => !next && close()}>
      <DialogContent className="bg-background/95 backdrop-blur-sm border shadow-sm">
        <DialogHeader>
          <DialogTitle>Export the catalog</DialogTitle>
          <DialogDescription>Exports the products matching your current filters: {describeCatalogFilters(filters)}.</DialogDescription>
        </DialogHeader>
        {total !== undefined && (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            About {total.toLocaleString()} {total === 1 ? "product" : "products"}, one row per pack size{includePriceStats ? " and currency" : ""}.
          </p>
        )}
        <fieldset className="space-y-2" disabled={exporter.running}>
          <legend className="text-sm font-semibold text-slate-900 dark:text-white">Format</legend>
          <div className="flex gap-4">
            {FORMATS.map((option) => (
              <label key={option.value} className="flex items-center gap-2 text-sm">
                <input type="radio" name="catalog-export-format" value={option.value} checked={format === option.value} onChange={() => setFormat(option.value)} />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Checkbox id="export-prices" checked={includePriceStats} disabled={exporter.running} onCheckedChange={(value) => setIncludePriceStats(value === true)} />
            <Label htmlFor="export-prices">Include price statistics</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="export-stores" checked={includeStoreNames} disabled={exporter.running} onCheckedChange={(value) => setIncludeStoreNames(value === true)} />
            <Label htmlFor="export-stores">Include store names</Label>
          </div>
        </div>
        {(includePriceStats || includeStoreNames) && (
          <p role="note" className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {EXPORT_WARNING}
          </p>
        )}
        <p className="text-xs text-slate-500">{BROWSER_BUILD_NOTE}</p>
        {format === "xlsx" && total !== undefined && total > XLSX_COMFORT_ROWS && <p className="text-xs text-amber-700 dark:text-amber-300">{LARGE_XLSX_NOTE}</p>}
        {exporter.running && (
          <div className="space-y-1" aria-live="polite">
            <Progress value={percent} aria-label="Export progress" />
            <p className="text-xs text-slate-500">
              {progress ? `Fetched ${progress.fetched.toLocaleString()}${progress.total ? ` of about ${progress.total.toLocaleString()}` : ""} rows` : "Starting export…"}
            </p>
          </div>
        )}
        {exporter.error && (
          <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
            {exporter.error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button disabled={exporter.running} onClick={() => void run()}>
            {exporter.running ? "Exporting…" : "Export"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
