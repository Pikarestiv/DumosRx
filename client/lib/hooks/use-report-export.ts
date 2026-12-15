"use client";

import { useCallback } from "react";
import {
  fetchSalesReportData,
  fetchStockBatchReportData,
  fetchProfitLossReportData,
  fetchCustomerReportData,
  fetchExpensesReportData,
  fetchTopSellersReportData,
  type SalesFilters,
} from "@/lib/db/queries/reports";
import { useStore } from "@/lib/context/store-context";
import { capitalizeWords } from "@/lib/hooks/use-uppercase-display";
import { formatDateToDDMMYYYY } from "@/lib/utils/date-utils";
import { generateReportPdfBlob } from "@/lib/utils/report-pdf";
import { downloadBlob, openBlobForPrint } from "@/lib/utils/download-blob";
import { STORAGE_KEYS } from "@/lib/storage-keys";

export interface RecentDownload {
  id: string;
  name: string;
  type: string;
  generatedAt: string;
  sizeLabel: string;
}

const STORAGE_KEY = STORAGE_KEYS.recentDownloads;

const SALES_TRANSACTION_COLUMN = "Transaction #";

const REPORT_CONFIG = {
  sales: {
    label: "Sales Report",
    filenamePrefix: "Sales_Report",
    fetch: fetchSalesReportData,
    headers: [SALES_TRANSACTION_COLUMN, "Date", "Customer", "Cashier", "Payment Method", "Subtotal", "Tax", "Discount", "Total", "Refunded", "Net Total", "Status"],
    columnFlex: [1.8, 1.3, 1.3, 1.2, 1, 1, 0.8, 1, 1, 1, 1, 1],
    dateColumns: ["Date"],
    takesDateRange: true,
    takesSalesFilters: true,
  },
  stock_batches: {
    label: "Inventory Valuation Report",
    filenamePrefix: "Inventory_Valuation_Report",
    fetch: () => fetchStockBatchReportData(),
    headers: ["Product", "Generic Name", "Form", "Strength", "Stock Qty", "Reorder Level", "Cost Price", "Selling Price", "Stock Value", "Nearest Expiry"],
    dateColumns: ["Nearest Expiry"],
    takesDateRange: false,
    takesSalesFilters: false,
  },
  "profit-loss": {
    label: "Profit & Loss",
    filenamePrefix: "ProfitLoss",
    fetch: fetchProfitLossReportData,
    headers: ["Month", "Revenue", "COGS", "Revenue Without Cost", "Gross Profit", "Expenses", "Net Profit", "Margin %"],
    dateColumns: [],
    takesDateRange: true,
    takesSalesFilters: true,
  },
  customers: {
    label: "Customer Report",
    filenamePrefix: "Customer_Report",
    fetch: () => fetchCustomerReportData(),
    headers: ["Name", "Phone", "Email", "Loyalty Points", "Outstanding Balance", "Credit Limit", "Total Purchases", "Total Spent", "Last Purchase"],
    dateColumns: ["Last Purchase"],
    takesDateRange: false,
    takesSalesFilters: false,
  },
  expenses: {
    label: "Expenses Report",
    filenamePrefix: "Expenses",
    fetch: fetchExpensesReportData,
    headers: ["Date", "Category", "Description", "Vendor", "Amount", "Payment Method", "Reference"],
    dateColumns: ["Date"],
    takesDateRange: true,
    takesSalesFilters: false,
  },
  top_sellers: {
    label: "Top Sellers Report",
    filenamePrefix: "Top_Sellers",
    fetch: fetchTopSellersReportData,
    headers: ["Product", "Category", "Qty Sold", "Revenue", "Avg Price"],
    dateColumns: [],
    takesDateRange: true,
    takesSalesFilters: true,
  },
} as const;

export type ReportId = keyof typeof REPORT_CONFIG;

const REPORT_LIST = Object.entries(REPORT_CONFIG).map(([id, c]) => ({
  id: id as ReportId,
  label: c.label,
}));

/** The column order a report's rows are presented in - shared by the CSV,
 * the PDF and the on-screen view so all three read the same. */
export const PAID_BY_METHOD_COLUMN = "Paid by Method";

export function getReportHeaders(reportId: ReportId, canViewCost = true, filters?: SalesFilters): string[] {
  const headers = REPORT_CONFIG[reportId].headers as unknown as string[];
  if (reportId === "sales" && filters?.paymentMethod) {
    const at = headers.indexOf("Total") + 1;
    return [...headers.slice(0, at), PAID_BY_METHOD_COLUMN, ...headers.slice(at)];
  }
  if (reportId === "stock_batches" && !canViewCost) {
    return headers.filter((h) => h !== "Cost Price" && h !== "Stock Value");
  }
  return headers;
}

// Whether a report's query takes dateFrom/dateTo at all - Inventory Valuation and Customer Loyalty are point-in-time snapshots, so the report…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#hooks-use-report-export-ts-L98
export function reportSupportsDateRange(reportId: ReportId): boolean {
  return REPORT_CONFIG[reportId].takesDateRange;
}

// Whether a report's query takes a SalesFilters object (staff id + payment method).
// Rationale: docs/CLIENT_LIB_COMMENTS.md#hooks-use-report-export-ts-L105
export function reportSupportsSalesFilters(reportId: ReportId): boolean {
  return REPORT_CONFIG[reportId].takesSalesFilters;
}

const DRILLDOWN_COLUMN_BY_REPORT: Partial<Record<ReportId, string>> = {
  sales: SALES_TRANSACTION_COLUMN,
};

// The column holding the reference a row drills down on, or undefined for a report whose rows stand for no single openable record (see client/…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#hooks-use-report-export-ts-L116
export function getReportDrilldownColumn(reportId: ReportId): string | undefined {
  return DRILLDOWN_COLUMN_BY_REPORT[reportId];
}

// Only these two report types carry a product or category name column, and both alias their SQL output to the exact header name (see fetchStoc…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-report-export-ts-L120
const NAME_COLUMNS_BY_REPORT: Partial<Record<ReportId, readonly string[]>> = {
  stock_batches: ["Product"],
  top_sellers: ["Product", "Category"],
};

// A filtered Profit & Loss reports 0 expenses on purpose - an expense carries no staff/payment-method attribution that means the same thing as…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#hooks-use-report-export-ts-L133
export const PROFIT_LOSS_FILTERED_NOTE =
  "Expenses are excluded because this report is filtered by staff or payment method - these figures are a contribution margin, not a full store P&L. Run it without a filter for the complete picture.";

// The note a report carries for the filters it was run with, if any.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#hooks-use-report-export-ts-L144
export function getReportNote(
  reportId: ReportId,
  filters?: SalesFilters,
): string | undefined {
  if (reportId === "profit-loss" && (filters?.staffId || filters?.paymentMethod)) {
    return PROFIT_LOSS_FILTERED_NOTE;
  }
  return undefined;
}

function formatCsv(
  headers: string[],
  rows: Record<string, unknown>[],
  note?: string,
): string {
  const escape = (v: unknown) => {
    const s = String(v ?? "");
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const headerRow = headers.map(escape).join(",");
  const dataRows = rows.map((row) => headers.map((h) => escape(row[h])).join(","));
  // The note goes above the header row (and is blank-line separated) so a
  // spreadsheet still reads the header + data block underneath it as a table.
  const noteRows = note ? [escape(note), ""] : [];
  return [...noteRows, headerRow, ...dataRows].join("\n");
}

function triggerCsvDownload(content: string, filename: string): number {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  return downloadBlob(blob, filename);
}

function saveToRecent(name: string, type: string, bytes: number) {
  const existing: RecentDownload[] = JSON.parse(
    localStorage.getItem(STORAGE_KEY) || "[]"
  );
  const kb = (bytes / 1024).toFixed(1);
  const mb = (bytes / 1024 / 1024).toFixed(2);
  const sizeLabel = bytes > 1024 * 100 ? `${mb} MB` : `${kb} KB`;
  const entry: RecentDownload = {
    id: crypto.randomUUID(),
    name,
    type,
    generatedAt: new Date().toISOString(),
    sizeLabel,
  };
  const updated = [entry, ...existing].slice(0, 10);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  return entry;
}

export interface UseReportExportOptions {
  canViewCost?: boolean;
}

export function useReportExport(options?: UseReportExportOptions) {
  const { storeProfile } = useStore();
  const canViewCost = options?.canViewCost ?? true;

  const getRows = useCallback(
    async (reportId: ReportId, dateFrom?: string, dateTo?: string, filters?: SalesFilters) => {
      const config = REPORT_CONFIG[reportId];
      let rows = await (config.takesSalesFilters
        ? (config.fetch as (from?: string, to?: string, filters?: SalesFilters) => Promise<Record<string, unknown>[]>)(dateFrom, dateTo, filters)
        : config.takesDateRange
          ? (config.fetch as (from?: string, to?: string) => Promise<Record<string, unknown>[]>)(dateFrom, dateTo)
          : (config.fetch as () => Promise<Record<string, unknown>[]>)());

      if (reportId === "stock_batches" && !canViewCost) {
        rows = rows.map((row) => {
          const sanitized = { ...row };
          delete sanitized["Cost Price"];
          delete sanitized["Stock Value"];
          return sanitized;
        });
      }

      const dateColumns = config.dateColumns as readonly string[];
      // CSV/PDF are plain text/data, not CSS-stylable HTML, so the store's
      // uppercase-display preference has to be baked into the string here.
      const nameColumns = NAME_COLUMNS_BY_REPORT[reportId];
      const uppercaseNames = storeProfile?.uppercase_display_enabled !== 0;
      if (dateColumns.length === 0 && !nameColumns) return rows;

      return rows.map((row) => {
        const formatted = { ...row };
        // The DB stores these as raw date/datetime strings; format them consistently (dd/mm/yyyy) instead of leaking whatever precision the underlying…
        // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-report-export-ts-L211
        for (const col of dateColumns) {
          const value = formatted[col];
          if (typeof value === "string" || value instanceof Date) {
            formatted[col] = formatDateToDDMMYYYY(value);
          }
        }
        if (nameColumns) {
          for (const col of nameColumns) {
            const value = formatted[col];
            if (typeof value === "string") {
              formatted[col] = uppercaseNames ? value.toUpperCase() : capitalizeWords(value);
            }
          }
        }
        return formatted;
      });
    },
    [storeProfile?.uppercase_display_enabled, canViewCost],
  );

  const exportReportCsv = useCallback(
    async (reportId: ReportId, dateFrom?: string, dateTo?: string, filters?: SalesFilters) => {
      const config = REPORT_CONFIG[reportId];
      const rows = await getRows(reportId, dateFrom, dateTo, filters);
      const headers = getReportHeaders(reportId, canViewCost, filters);
      const csv = formatCsv(
        headers,
        rows,
        getReportNote(reportId, filters),
      );
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename = `${config.filenamePrefix}_${dateStr}.csv`;
      const bytes = triggerCsvDownload(csv, filename);
      saveToRecent(filename, config.label, bytes);
    },
    [getRows, canViewCost],
  );

  const buildReportPdfBlob = useCallback(
    async (reportId: ReportId, dateFrom?: string, dateTo?: string, filters?: SalesFilters) => {
      const config = REPORT_CONFIG[reportId];
      const rows = await getRows(reportId, dateFrom, dateTo, filters);
      const headers = getReportHeaders(reportId, canViewCost, filters);
      // Reports configured takesDateRange:
      // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-report-export-ts-L256
      const subtitle =
        config.takesDateRange && dateFrom && dateTo
          ? `${formatDateToDDMMYYYY(dateFrom)} – ${formatDateToDDMMYYYY(dateTo)}`
          : undefined;
      return generateReportPdfBlob({
        storeName: storeProfile?.name || "Store",
        title: config.label,
        subtitle,
        // Sits under the subtitle in the PDF's header block - same mechanism, a second line, so a caveat about the figures travels with the exported d…
        // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-report-export-ts-L269
        note: getReportNote(reportId, filters),
        headers,
        rows,
        columnFlex: (config as { columnFlex?: number[] }).columnFlex,
      });
    },
    [getRows, storeProfile?.name, canViewCost],
  );

  const downloadReportPdf = useCallback(
    async (reportId: ReportId, dateFrom?: string, dateTo?: string, filters?: SalesFilters) => {
      const config = REPORT_CONFIG[reportId];
      const blob = await buildReportPdfBlob(reportId, dateFrom, dateTo, filters);
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename = `${config.filenamePrefix}_${dateStr}.pdf`;
      const bytes = downloadBlob(blob, filename);
      saveToRecent(filename, config.label, bytes);
    },
    [buildReportPdfBlob],
  );

  const printReport = useCallback(
    async (reportId: ReportId, dateFrom?: string, dateTo?: string, filters?: SalesFilters) => {
      const blob = await buildReportPdfBlob(reportId, dateFrom, dateTo, filters);
      openBlobForPrint(blob);
    },
    [buildReportPdfBlob],
  );

  const getRecentDownloads = useCallback((): RecentDownload[] => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    } catch {
      return [];
    }
  }, []);

  return {
    getRows,
    exportReportCsv,
    downloadReportPdf,
    printReport,
    getRecentDownloads,
    reportList: REPORT_LIST,
  };
}
