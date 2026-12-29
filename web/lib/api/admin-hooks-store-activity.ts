import { useInfiniteQuery } from "@tanstack/react-query";
import { webApiClient } from "./client";
import { useScopedKey } from "./query-scope";
import type { StoreActivityKind, StoreActivityPage } from "@/lib/types/admin-store-activity";

export const useStoreActivity = (storeId: string, kind: StoreActivityKind) =>
  useInfiniteQuery({
    queryKey: useScopedKey(["admin-store-activity", storeId, kind]),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      if (kind !== "all") params.set("kind", kind);
      if (pageParam) params.set("cursor", pageParam);
      const query = params.toString();
      return webApiClient.request<StoreActivityPage>(`admin/stores/${storeId}/activity${query ? `?${query}` : ""}`);
    },
    getNextPageParam: (lastPage) => lastPage.next_cursor,
    enabled: Boolean(storeId),
    staleTime: 30 * 1000,
  });
