"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useDebounce } from "@/hooks/use-debounce";
import type { AdminUserSignedIn } from "@/lib/types/admin";

export type UsersTab = "owners" | "team";

export interface UsersUrlState {
  tab: UsersTab;
  search: string;
  signedIn: AdminUserSignedIn;
  page: number;
  user: string | null;
  add: boolean;
}

const SEARCH_DEBOUNCE_MS = 300;
const SIGNED_IN = new Set<AdminUserSignedIn>(["never", "stale_30d"]);

export function parseUsersUrl(params: URLSearchParams): UsersUrlState {
  const signedIn = params.get("signed_in") ?? "";
  const page = Number.parseInt(params.get("page") ?? "1", 10);
  return {
    tab: params.get("tab") === "team" ? "team" : "owners",
    search: (params.get("search") ?? "").trim(),
    signedIn: SIGNED_IN.has(signedIn as AdminUserSignedIn) ? (signedIn as AdminUserSignedIn) : "",
    page: Number.isFinite(page) && page > 1 ? page : 1,
    user: params.get("user") || null,
    add: params.get("add") === "1",
  };
}

function toParams(state: UsersUrlState): string {
  const params = new URLSearchParams();
  if (state.tab === "team") params.set("tab", "team");
  if (state.search) params.set("search", state.search);
  if (state.signedIn) params.set("signed_in", state.signedIn);
  if (state.page > 1) params.set("page", String(state.page));
  if (state.user) params.set("user", state.user);
  if (state.add) params.set("add", "1");
  return params.toString();
}

export function useUsersUrl() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const query = searchParams?.toString() ?? "";
  const state = useMemo(() => parseUsersUrl(new URLSearchParams(query)), [query]);

  const [searchInput, setSearchInput] = useState(state.search);
  const debounced = useDebounce(searchInput, SEARCH_DEBOUNCE_MS);
  const [seenUrlSearch, setSeenUrlSearch] = useState(state.search);

  const update = useCallback(
    (patch: Partial<UsersUrlState>) => {
      const next = { ...state, ...patch };
      const filtersChanged = ["tab", "search", "signedIn"].some((key) => key in patch);
      const qs = toParams(filtersChanged && !("page" in patch) ? { ...next, page: 1 } : next);
      const url = qs ? `${pathname}?${qs}` : pathname;
      if (!state.user && next.user) router.push(url, { scroll: false });
      else router.replace(url, { scroll: false });
    },
    [state, router, pathname],
  );

  useEffect(() => {
    const next = debounced.trim();
    if (next !== state.search && debounced === searchInput) update({ search: next });
  }, [debounced, searchInput, state.search, update]);

  if (state.search !== seenUrlSearch) {
    setSeenUrlSearch(state.search);
    if (state.search !== debounced.trim()) setSearchInput(state.search);
  }

  return { state, searchInput, setSearchInput, update };
}
