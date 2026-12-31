import type { CatalogFilters, CatalogPageSize, CatalogMissing, CatalogSource, CatalogStatusFilter } from "@/lib/types/admin-catalog";

export const CATALOG_MISSING: readonly CatalogMissing[] = ["category", "barcode", "nafdac", "details"];
export const CATALOG_SOURCES: readonly CatalogSource[] = ["You", "NAFDAC", "Suggestions", "Store"];
export const CATALOG_STATUSES: readonly CatalogStatusFilter[] = ["active", "archived", "all"];

export const CATALOG_PAGE_SIZES: readonly CatalogPageSize[] = [10, 25, 50];
export const CATALOG_DEFAULT_PAGE_SIZE: CatalogPageSize = 50;

export const CATALOG_SEARCH_MAX = 100;
export const CATALOG_PAGE_MAX = 100000;

export const normalizeCatalogSearch = (value: string) => value.trim().slice(0, CATALOG_SEARCH_MAX).trim();

const parsePage = (value: string | null) => {
  if (!value || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= CATALOG_PAGE_MAX ? page : 1;
};

const parsePageSize = (value: string | null): CatalogPageSize =>
  CATALOG_PAGE_SIZES.find((size) => String(size) === value) ?? CATALOG_DEFAULT_PAGE_SIZE;

const pick = <T extends string>(allowed: readonly T[], value: string | null): T | null =>
  allowed.find((candidate) => candidate === value) ?? null;

export const parseMatchesPage = (params: URLSearchParams) => parsePage(params.get("mpage"));

export const parseDecisionsPage = (params: URLSearchParams) => parsePage(params.get("dpage"));

export function parseCatalogFilters(params: URLSearchParams): CatalogFilters {
  return {
    search: normalizeCatalogSearch(params.get("search") ?? ""),
    missing: pick(CATALOG_MISSING, params.get("missing")) ?? "",
    status: pick(CATALOG_STATUSES, params.get("status")) ?? "active",
    source: pick(CATALOG_SOURCES, params.get("source")) ?? "",
    page: parsePage(params.get("page")),
    perPage: parsePageSize(params.get("per_page")),
  };
}

export function catalogFiltersToParams(filters: CatalogFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.missing) params.set("missing", filters.missing);
  if (filters.status !== "active") params.set("status", filters.status);
  if (filters.source) params.set("source", filters.source);
  if (filters.page > 1) params.set("page", String(filters.page));
  if (filters.perPage !== CATALOG_DEFAULT_PAGE_SIZE) params.set("per_page", String(filters.perPage));
  return params;
}
