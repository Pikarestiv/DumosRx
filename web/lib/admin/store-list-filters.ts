export const STORE_LIST_TABS = ["all", "need_you", "trial", "test", "archived"] as const;
export const STORE_LIST_STATUSES = ["sync_failing", "offline", "setting_up", "quiet", "selling", "suspended"] as const;
export const STORE_LIST_PLANS = ["starter", "pro", "enterprise"] as const;
export const STORE_LIST_SORTS = ["needs_you", "created_at", "name"] as const;

export type StoreListTab = (typeof STORE_LIST_TABS)[number];
export type StoreListStatus = (typeof STORE_LIST_STATUSES)[number];
export type StoreListPlan = (typeof STORE_LIST_PLANS)[number];
export type StoreListSort = (typeof STORE_LIST_SORTS)[number];

export interface StoreListFilters {
  tab: StoreListTab;
  search: string;
  status: StoreListStatus | "";
  plan: StoreListPlan | "";
  manager: string;
  sort: StoreListSort;
  page: number;
}

export const STORE_LIST_DEFAULTS: StoreListFilters = {
  tab: "all",
  search: "",
  status: "",
  plan: "",
  manager: "",
  sort: "needs_you",
  page: 1,
};

export const STORE_LIST_SEARCH_MAX = 100;
const PAGE_MAX = 100000;
const MANAGER_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

export const normalizeStoreListSearch = (value: string) => value.trim().slice(0, STORE_LIST_SEARCH_MAX).trim();

const pick = <T extends string>(allowed: readonly T[], value: string | null): T | null =>
  allowed.find((candidate) => candidate === value) ?? null;

const parsePage = (value: string | null) => {
  if (!value || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= PAGE_MAX ? page : 1;
};

export function parseStoreListFilters(params: URLSearchParams): StoreListFilters {
  const manager = params.get("manager") ?? "";
  return {
    tab: pick(STORE_LIST_TABS, params.get("tab")) ?? STORE_LIST_DEFAULTS.tab,
    search: normalizeStoreListSearch(params.get("search") ?? ""),
    status: pick(STORE_LIST_STATUSES, params.get("status")) ?? "",
    plan: pick(STORE_LIST_PLANS, params.get("plan")) ?? "",
    manager: MANAGER_PATTERN.test(manager) ? manager : "",
    sort: pick(STORE_LIST_SORTS, params.get("sort")) ?? STORE_LIST_DEFAULTS.sort,
    page: parsePage(params.get("page")),
  };
}

export function storeListFiltersToParams(filters: StoreListFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.tab !== STORE_LIST_DEFAULTS.tab) params.set("tab", filters.tab);
  if (filters.search) params.set("search", filters.search);
  if (filters.status) params.set("status", filters.status);
  if (filters.plan) params.set("plan", filters.plan);
  if (filters.manager) params.set("manager", filters.manager);
  if (filters.sort !== STORE_LIST_DEFAULTS.sort) params.set("sort", filters.sort);
  if (filters.page > 1) params.set("page", String(filters.page));
  return params;
}

export function storeListApiQuery(filters: Partial<StoreListFilters>): URLSearchParams {
  const query = new URLSearchParams({ page: String(filters.page ?? 1) });
  if (filters.tab) query.set("tab", filters.tab);
  if (filters.search) query.set("search", filters.search);
  if (filters.status) query.set("operating_status", filters.status);
  if (filters.plan) query.set("plan", filters.plan);
  if (filters.manager) query.set("manager", filters.manager);
  if (filters.sort) {
    query.set("sort", filters.sort);
    if (filters.sort !== "needs_you") query.set("direction", filters.sort === "name" ? "asc" : "desc");
  }
  return query;
}
