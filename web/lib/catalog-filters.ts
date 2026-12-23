import type { CatalogFilters, CatalogMissing, CatalogSource, CatalogStatusFilter } from "@/lib/types/admin-catalog";

export const CATALOG_MISSING: readonly CatalogMissing[] = ["category", "barcode", "nafdac", "details"];
export const CATALOG_SOURCES: readonly CatalogSource[] = ["You", "NAFDAC", "Suggestions", "Store"];
export const CATALOG_STATUSES: readonly CatalogStatusFilter[] = ["active", "archived", "all"];

const pick = <T extends string>(allowed: readonly T[], value: string | null): T | null =>
  allowed.find((candidate) => candidate === value) ?? null;

export function parseCatalogFilters(params: URLSearchParams): CatalogFilters {
  const page = Number.parseInt(params.get("page") ?? "", 10);
  return {
    search: params.get("search") ?? "",
    missing: pick(CATALOG_MISSING, params.get("missing")) ?? "",
    status: pick(CATALOG_STATUSES, params.get("status")) ?? "active",
    source: pick(CATALOG_SOURCES, params.get("source")) ?? "",
    page: Number.isFinite(page) && page > 1 ? page : 1,
  };
}

export function catalogFiltersToParams(filters: CatalogFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.missing) params.set("missing", filters.missing);
  if (filters.status !== "active") params.set("status", filters.status);
  if (filters.source) params.set("source", filters.source);
  if (filters.page > 1) params.set("page", String(filters.page));
  return params;
}
