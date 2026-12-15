"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { format, subDays } from "date-fns";
import { toast } from "sonner";
import {
  reportSupportsDateRange,
  reportSupportsSalesFilters,
  useReportExport,
  type ReportId,
} from "@/lib/hooks/use-report-export";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useSyncQueueCount } from "@/lib/hooks/use-sync-indicator-state";
import { findReportEntry, getReportCatalog } from "@/lib/constants/report-catalog";
import { queryKeys } from "@/lib/query-keys";
import { toQueryRange } from "@/lib/utils/date-range";
import { describeReportFreshness } from "@/lib/utils/report-run-description";
import { getLastSyncTime } from "@/lib/storage-keys";
import type { ReportFiltersValue } from "@/components/reports/report-filters-bar";

export type ReportAction = "csv" | "pdf" | "print";

const RECENT_CHIP_LIMIT = 3;

export function defaultReportFilters(): ReportFiltersValue {
  return {
    dateRange: {
      from: format(subDays(new Date(), 29), "yyyy-MM-dd"),
      to: format(new Date(), "yyyy-MM-dd"),
    },
  };
}

export function useReportCenter({ preferFirstReport }: { preferFirstReport: boolean }) {
  const canExport = useHasPermission("export_reports");
  const canViewFinancialReports = useHasPermission("view_financial_reports");
  const canViewCost = useHasPermission("view_cost_fields");
  const router = useRouter();
  const searchParams = useSearchParams();
  const hydrated = useHydrated();
  const pendingCount = useSyncQueueCount();

  const catalog = useMemo(
    () => getReportCatalog({ canViewFinancialReports, canViewCost }),
    [canViewFinancialReports, canViewCost],
  );
  const requested = findReportEntry(catalog, searchParams.get("report"));
  const selected = requested ?? (preferFirstReport ? catalog[0].reports[0] : undefined);

  const [filtersById, setFiltersById] = useState<Map<ReportId, ReportFiltersValue>>(new Map());
  const [exporting, setExporting] = useState(false);
  const [recentVersion, setRecentVersion] = useState(0);
  const { getRows, exportReportCsv, downloadReportPdf, printReport, getRecentDownloads, reportList } =
    useReportExport({ canViewCost });

  const filters = (selected && filtersById.get(selected.id)) || defaultReportFilters();
  const takesDateRange = selected ? reportSupportsDateRange(selected.id) : false;
  const takesSalesFilters = selected ? reportSupportsSalesFilters(selected.id) : false;
  const salesFilters = takesSalesFilters
    ? { staffId: filters.staffId, paymentMethod: filters.paymentMethod }
    : {};
  const range = takesDateRange ? toQueryRange(filters.dateRange) : { from: undefined, to: undefined };

  const rowsQuery = useQuery({
    ...queryKeys.bi.reportRows(
      selected?.id ?? "none",
      range.from,
      range.to,
      salesFilters.staffId,
      salesFilters.paymentMethod,
      canViewCost,
    ),
    queryFn: () => (selected ? getRows(selected.id, range.from, range.to, salesFilters) : Promise.resolve([])),
    enabled: !!selected,
  });

  const selectReport = (id: ReportId | null) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", "reports");
    if (id) params.set("report", id);
    else params.delete("report");
    const href = `/reports?${params.toString()}`;
    if (id) router.push(href, { scroll: false });
    else router.replace(href, { scroll: false });
  };

  const setFilters = (next: ReportFiltersValue) => {
    if (!selected) return;
    setFiltersById((prev) => new Map(prev).set(selected.id, next));
  };

  const runExport = async (action: ReportAction) => {
    if (!selected) return;
    setExporting(true);
    try {
      if (action === "csv") await exportReportCsv(selected.id, range.from, range.to, salesFilters);
      else if (action === "pdf") await downloadReportPdf(selected.id, range.from, range.to, salesFilters);
      else await printReport(selected.id, range.from, range.to, salesFilters);
      if (action !== "print") toast.success("Export successful", { description: "Your file has been downloaded." });
      setRecentVersion((v) => v + 1);
    } catch (err) {
      console.error(err);
      toast.error("Export failed", { description: "Something went wrong generating the report." });
    } finally {
      setExporting(false);
    }
  };

  const recentReports = useMemo(() => {
    if (!hydrated || recentVersion < 0) return [];
    const entries = catalog.flatMap((group) => group.reports);
    const byLabel = new Map<string, (typeof entries)[number]>(
      reportList.flatMap(({ id, label }) => {
        const entry = entries.find((e) => e.id === id);
        return entry ? [[label as string, entry] as const] : [];
      }),
    );
    const seen = new Set<ReportId>();
    const chips: { id: ReportId; title: string; generatedAt: string }[] = [];
    for (const download of getRecentDownloads()) {
      const entry = byLabel.get(download.type);
      if (!entry || seen.has(entry.id)) continue;
      seen.add(entry.id);
      chips.push({ id: entry.id, title: entry.title, generatedAt: download.generatedAt });
      if (chips.length === RECENT_CHIP_LIMIT) break;
    }
    return chips;
  }, [hydrated, catalog, getRecentDownloads, reportList, recentVersion]);

  const freshness = describeReportFreshness({
    lastSyncAt: hydrated ? getLastSyncTime() : null,
    pendingCount,
  });

  return {
    catalog,
    selected,
    selectReport,
    filters,
    setFilters,
    takesDateRange,
    takesSalesFilters,
    rows: rowsQuery.data ?? [],
    isLoading: rowsQuery.isLoading,
    loadFailed: rowsQuery.isError,
    generatedAt: rowsQuery.dataUpdatedAt,
    exporting,
    runExport,
    canExport,
    canViewCost,
    recentReports,
    freshness: hydrated ? freshness : null,
  };
}

