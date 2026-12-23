"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useDebounce } from "@/hooks/use-debounce";
import { catalogFiltersToParams, normalizeCatalogSearch, parseCatalogFilters } from "@/lib/catalog-filters";
import type { CatalogFilters } from "@/lib/types/admin-catalog";

const SEARCH_DEBOUNCE_MS = 300;

export function useCatalogFilters() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const query = searchParams.toString();
  const filters = useMemo(() => parseCatalogFilters(new URLSearchParams(query)), [query]);
  const family = searchParams.get("family");

  const [searchInput, setSearchInput] = useState(filters.search);
  const debounced = useDebounce(searchInput, SEARCH_DEBOUNCE_MS);
  const [seenUrlSearch, setSeenUrlSearch] = useState(filters.search);

  const navigate = useCallback(
    (next: CatalogFilters, familyId: string | null) => {
      const params = catalogFiltersToParams(next);
      if (familyId) params.set("family", familyId);
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    },
    [router, pathname],
  );

  const setFilters = useCallback(
    (patch: Partial<CatalogFilters>) => navigate({ ...filters, page: 1, ...patch }, null),
    [filters, navigate],
  );

  const openFamily = useCallback((id: string | null) => navigate(filters, id), [filters, navigate]);

  useEffect(() => {
    const next = normalizeCatalogSearch(debounced);
    if (next !== filters.search && debounced === searchInput) {
      setFilters({ search: next });
    }
  }, [debounced, searchInput, filters.search, setFilters]);

  if (filters.search !== seenUrlSearch) {
    setSeenUrlSearch(filters.search);
    if (filters.search !== normalizeCatalogSearch(debounced)) setSearchInput(filters.search);
  }

  return { filters, family, searchInput, setSearchInput, setFilters, openFamily };
}
