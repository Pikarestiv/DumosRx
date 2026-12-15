"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, Info, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/search-input";
import { genericFuzzySearch } from "@/lib/utils/search";
import { getReportHeaders, getReportLayout, getReportNote, type ReportId } from "@/lib/hooks/use-report-export";
import { formatReportCell, reportTotals } from "@/lib/utils/report-cell-format";
import type { ReportAction } from "@/lib/hooks/use-report-center";
import type { ReportCatalogEntry } from "@/lib/constants/report-catalog";
import type { ReportFreshness } from "@/lib/utils/report-run-description";
import { getReportSummary } from "@/lib/utils/report-summary";
import { ReportFiltersBar, type ReportFiltersValue } from "./report-filters-bar";
import { ReportTableView, type ReportRow } from "./report-table-view";
import { ReportExportMenu } from "./report-export-menu";
import { ReportSummaryStrip } from "./report-summary-strip";
import { ReportFreshnessNote } from "./report-freshness-note";

interface ReportPanelProps {
  report: ReportCatalogEntry;
  rows: ReportRow[];
  isLoading: boolean;
  loadFailed: boolean;
  filters: ReportFiltersValue;
  onFiltersChange: (filters: ReportFiltersValue) => void;
  takesDateRange: boolean;
  takesSalesFilters: boolean;
  freshness: ReportFreshness | null;
  generatedLine: string | null;
  currencyCode?: string;
  canViewCost: boolean;
  canExport: boolean;
  isExporting: boolean;
  onExport: (action: ReportAction) => void;
  onRowClick?: (row: ReportRow) => void;
  onBack: () => void;
}

export function ReportPanel({
  report,
  rows,
  isLoading,
  loadFailed,
  filters,
  onFiltersChange,
  takesDateRange,
  takesSalesFilters,
  freshness,
  generatedLine,
  currencyCode,
  canViewCost,
  canExport,
  isExporting,
  onExport,
  onRowClick,
  onBack,
}: ReportPanelProps) {
  const [search, setSearch] = useState("");
  const filteredMethod = takesSalesFilters ? filters.paymentMethod : undefined;
  const headers = useMemo(
    () => getReportHeaders(report.id as ReportId, canViewCost, { paymentMethod: filteredMethod }),
    [report.id, canViewCost, filteredMethod],
  );
  const note = getReportNote(report.id, { staffId: filters.staffId, paymentMethod: filters.paymentMethod });
  const layout = getReportLayout(report.id, headers);
  const summary = useMemo(() => getReportSummary(report.id, rows), [report.id, rows]);
  const visibleRows = useMemo(
    () => (search.trim() ? genericFuzzySearch(search, rows, headers as (keyof ReportRow)[]).results : rows),
    [search, rows, headers],
  );

  return (
    <section
      aria-labelledby="report-panel-title"
      className="lg:bg-white lg:dark:bg-slate-900 lg:rounded-3xl lg:border lg:border-slate-200 lg:dark:border-slate-800 lg:shadow-sm min-w-0"
    >
      <header className="flex items-start gap-3 pb-3 lg:px-6 lg:pt-5">
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden -ml-2 shrink-0"
          onClick={onBack}
          aria-label="Back to all reports"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="flex-1 min-w-0">
          <h2 id="report-panel-title" className="font-serif text-xl font-bold leading-tight">
            {report.title}
          </h2>
          <p className="text-[13px] text-muted-foreground mt-0.5">{report.description}</p>
        </div>
        {canExport && <ReportExportMenu isExporting={isExporting} onExport={onExport} />}
      </header>

      <div className="space-y-3 lg:px-6 pb-4">
        {(takesDateRange || takesSalesFilters) && (
          <ReportFiltersBar
            value={filters}
            onChange={onFiltersChange}
            showDateRange={takesDateRange}
            showStaff={takesSalesFilters}
            showPaymentMethod={takesSalesFilters}
          />
        )}
        <ReportFreshnessNote freshness={freshness} />
        {note && (
          <div role="note" className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-800 dark:text-amber-400">
            <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>{note}</span>
          </div>
        )}
      </div>

      {!isLoading && !loadFailed && rows.length > 0 && (
        <ReportSummaryStrip items={summary} currencyCode={currencyCode} />
      )}

      <div className="space-y-3 lg:px-6 py-4">
        {rows.length > 0 && (
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search these rows..."
            aria-label="Search report rows"
          />
        )}
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground text-[13px]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading report...
          </div>
        ) : loadFailed ? (
          <p role="alert" className="py-12 text-center text-[13px] text-muted-foreground">
            This report couldn&apos;t be read from this device. Try again, or restart the app if it keeps happening.
          </p>
        ) : (
          <ReportTableView
            rows={visibleRows}
            headers={headers}
            formatCell={(column, value) => formatReportCell(column, value, layout, currencyCode)}
            rightAligned={layout.rightAligned}
            wideColumns={layout.wideColumns}
            mediumColumns={layout.mediumColumns}
            totals={reportTotals(visibleRows, layout, currencyCode)}
            onRowClick={onRowClick}
            emptyTitle={rows.length > 0 ? "No rows match your search" : "Nothing in this report yet"}
            emptyDescription={rows.length > 0 ? "Clear the search box to see every row." : report.emptyHint}
          />
        )}
      </div>

      {generatedLine && (
        <p className="text-[11.5px] text-muted-foreground border-t border-slate-200 dark:border-slate-800 pt-3 pb-5 lg:px-6">
          {generatedLine}
        </p>
      )}
    </section>
  );
}
