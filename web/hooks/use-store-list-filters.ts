"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useDebounce } from "@/hooks/use-debounce";
import {
  normalizeStoreListSearch,
  parseStoreListFilters,
  storeListFiltersToParams,
  type StoreListFilters,
} from "@/lib/admin/store-list-filters";

const SEARCH_DEBOUNCE_MS = 300;

export function useStoreListFilters() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const query = searchParams.toString();
  const filters = useMemo(() => parseStoreListFilters(new URLSearchParams(query)), [query]);

  const [searchInput, setSearchInput] = useState(filters.search);
  const debounced = useDebounce(searchInput, SEARCH_DEBOUNCE_MS);
  const [seenUrlSearch, setSeenUrlSearch] = useState(filters.search);

  const navigate = useCallback(
    (next: StoreListFilters) => {
      const qs = storeListFiltersToParams(next).toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    },
    [router, pathname],
  );

  const setFilters = useCallback(
    (patch: Partial<Omit<StoreListFilters, "page">>) => navigate({ ...filters, ...patch, page: 1 }),
    [filters, navigate],
  );

  const setPage = useCallback((page: number) => navigate({ ...filters, page }), [filters, navigate]);

  useEffect(() => {
    const next = normalizeStoreListSearch(debounced);
    if (next !== filters.search && debounced === searchInput) setFilters({ search: next });
  }, [debounced, searchInput, filters.search, setFilters]);

  if (filters.search !== seenUrlSearch) {
    setSeenUrlSearch(filters.search);
    if (filters.search !== normalizeStoreListSearch(debounced)) setSearchInput(filters.search);
  }

  return { filters, searchInput, setSearchInput, setFilters, setPage };
}
