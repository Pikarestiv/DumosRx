import { webApiClient } from "@/lib/api/client";
import { neutralizeCell } from "@/lib/utils";
import type { CatalogFilters } from "@/lib/types/admin-catalog";

export type CatalogExportFormat = "csv" | "xlsx";

export interface CatalogExportOptions {
  format: CatalogExportFormat;
  includePriceStats: boolean;
  includeStoreNames: boolean;
}

export type CatalogExportRow = Record<string, string | number | null>;

interface CatalogExportPage {
  export_id: string;
  columns?: string[];
  rows: CatalogExportRow[];
  next_after: string | null;
  total_estimate?: number;
}

export interface CatalogExportProgress {
  fetched: number;
  total: number | null;
}

export const CATALOG_EXPORT_PATH = "admin/catalog/export";
export const CATALOG_EXPORT_PAGE_SIZE = 500;
export const CATALOG_EXPORT_READY = "Export ready";

export const CATALOG_EXPORT_PRICE_COLUMNS: ReadonlySet<string> = new Set(["price_min", "price_avg", "price_max"]);
const COUNT_COLUMNS: ReadonlySet<string> = new Set(["store_count", "priced_stores"]);

export const catalogExportCell = (column: string, value: CatalogExportRow[string] | undefined): string | number | null => {
  if (value === null || value === undefined || value === "") return null;
  if (CATALOG_EXPORT_PRICE_COLUMNS.has(column) || COUNT_COLUMNS.has(column)) {
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return neutralizeCell(String(value));
};

const STATUS_LABELS = new Map([["active", "active"], ["archived", "archived"], ["all", "all statuses"]]);
const MISSING_LABELS = new Map([["category", "missing a category"], ["barcode", "missing a barcode"], ["nafdac", "missing a NAFDAC number"], ["details", "missing details"]]);
const SOURCE_LABELS = new Map([["NAFDAC", "from NAFDAC"], ["Store", "from store scans"], ["Suggestions", "from the suggestions file"], ["You", "set by you"]]);

const ERROR_MESSAGES = new Map([
  [403, "Only a Super Admin can export the catalog."],
  [422, "The export was not accepted. Refresh the page and try again."],
  [429, "Too many exports started. Wait a minute, then try again."],
]);
export const CATALOG_EXPORT_FAILED = "The export failed. Try again.";

export const catalogExportError = (error: unknown): string => {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return (status !== undefined && ERROR_MESSAGES.get(status)) || CATALOG_EXPORT_FAILED;
};

export const describeCatalogFilters = (filters: CatalogFilters): string =>
  [
    STATUS_LABELS.get(filters.status) ?? "active",
    filters.search ? `matching “${filters.search}”` : null,
    filters.missing ? MISSING_LABELS.get(filters.missing) : null,
    filters.source ? SOURCE_LABELS.get(filters.source) : null,
  ]
    .filter(Boolean)
    .join(", ");

export const catalogExportFileName = (extension: "csv" | "xlsx", now: Date = new Date()) =>
  `dumosrx-catalog-${now.toISOString().slice(0, 16).replace("T", "-").replace(":", "")}.${extension}`;

export const catalogExportBody = (filters: CatalogFilters, options: CatalogExportOptions) => ({
  format: "json",
  include_price_stats: options.includePriceStats,
  include_store_names: options.includeStoreNames,
  filters: { search: filters.search || null, missing: filters.missing || null, status: filters.status, source: filters.source || null },
});

const abortError = () => new DOMException("Export cancelled", "AbortError");

export async function fetchCatalogExportRows(
  filters: CatalogFilters,
  options: CatalogExportOptions,
  signal: AbortSignal,
  onProgress: (progress: CatalogExportProgress) => void,
): Promise<{ columns: string[]; rows: CatalogExportRow[] }> {
  const body = { ...catalogExportBody(filters, options), limit: CATALOG_EXPORT_PAGE_SIZE };
  const first = await webApiClient.request<CatalogExportPage>(CATALOG_EXPORT_PATH, { method: "POST", body, signal });
  const rows = [...first.rows];
  const total = first.total_estimate ?? null;
  let after = first.next_after;
  onProgress({ fetched: rows.length, total });
  while (after !== null) {
    if (signal.aborted) throw abortError();
    const page = await webApiClient.request<CatalogExportPage>(CATALOG_EXPORT_PATH, {
      method: "POST",
      body: { format: "json", limit: CATALOG_EXPORT_PAGE_SIZE, after, export_id: first.export_id },
      signal,
    });
    rows.push(...page.rows);
    after = page.next_after;
    onProgress({ fetched: rows.length, total });
  }
  if (signal.aborted) throw abortError();
  return { columns: first.columns ?? [], rows };
}
