"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useDebounce } from "@/hooks/use-debounce";
import { catalogFiltersToParams, normalizeCatalogSearch, parseCatalogFilters, parseMatchesPage } from "@/lib/catalog-filters";
import type { CatalogFilters } from "@/lib/types/admin-catalog";

const SEARCH_DEBOUNCE_MS = 300;

export type CatalogTab = "catalog" | "matches";

export function useCatalogFilters() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const query = searchParams.toString();
  const filters = useMemo(() => parseCatalogFilters(new URLSearchParams(query)), [query]);
  const matchesPage = useMemo(() => parseMatchesPage(new URLSearchParams(query)), [query]);
  const family = searchParams.get("family");
  const tab: CatalogTab = searchParams.get("tab") === "matches" ? "matches" : "catalog";

  const [searchInput, setSearchInput] = useState(filters.search);
  const debounced = useDebounce(searchInput, SEARCH_DEBOUNCE_MS);
  const [seenUrlSearch, setSeenUrlSearch] = useState(filters.search);

  const navigate = useCallback(
    (next: CatalogFilters, familyId: string | null, nextTab: CatalogTab = tab, nextMatchesPage = matchesPage) => {
      const params = catalogFiltersToParams(next);
      if (nextTab === "matches") params.set("tab", "matches");
      if (nextTab === "matches" && nextMatchesPage > 1) params.set("mpage", String(nextMatchesPage));
      if (familyId) params.set("family", familyId);
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    },
    [router, pathname, tab, matchesPage],
  );

  const setFilters = useCallback(
    (patch: Partial<CatalogFilters>) => navigate({ ...filters, page: 1, ...patch }, null, tab, 1),
    [filters, navigate, tab],
  );

  const setTab = useCallback((next: CatalogTab) => navigate(filters, null, next, 1), [filters, navigate]);

  const setMatchesPage = useCallback((page: number) => navigate(filters, null, "matches", page), [filters, navigate]);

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

  return { filters, family, tab, matchesPage, setMatchesPage, setTab, searchInput, setSearchInput, setFilters, openFamily };
}
