"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";
import { useStore } from "@/lib/context/store-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { getAuthToken } from "@/lib/storage-keys";
import type { OnlineOrdersResponse } from "@/lib/types/online-order";

export const ONLINE_ORDER_POLL_MS = 60_000;

function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

export function useIsOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

export interface OnlineOrdersAccess {
  storeId: string | null;
  isOnline: boolean;
  allowed: boolean;
}

// Cloud-linked, storefront on, and allowed to sell. Online state is separate so the UI can say "offline" instead of hiding.
export function useOnlineOrdersAccess(): OnlineOrdersAccess {
  const { storeProfile } = useStore();
  const canSell = useHasPermission("process_sales");
  const isOnline = useIsOnline();
  const storeId = storeProfile?.id ?? null;
  const allowed = Boolean(storeId) && canSell && storeProfile?.online_store_enabled === 1 && Boolean(getAuthToken());
  return { storeId, isOnline, allowed };
}

export function useOnlineOrdersList(open: boolean) {
  const { storeId, isOnline, allowed } = useOnlineOrdersAccess();
  const query = useQuery({
    ...queryKeys.onlineOrders.list(storeId),
    queryFn: (): Promise<OnlineOrdersResponse> => apiClient.getOnlineOrders(storeId),
    enabled: open && allowed && isOnline,
    networkMode: "always",
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
  return { ...query, isOnline, storeId, allowed };
}

export function usePendingOnlineOrdersQuery() {
  const { storeId, isOnline, allowed } = useOnlineOrdersAccess();
  const query = useQuery({
    ...queryKeys.onlineOrders.pending(storeId),
    queryFn: (): Promise<OnlineOrdersResponse> => apiClient.getOnlineOrders(storeId, "pending"),
    enabled: allowed && isOnline,
    networkMode: "always",
    refetchInterval: ONLINE_ORDER_POLL_MS,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    staleTime: ONLINE_ORDER_POLL_MS / 2,
    retry: false,
  });
  const pending = useMemo(() => (query.data?.orders ?? []).filter((o) => o.order_status === "pending"), [query.data]);
  const awaitingSale = useMemo(() => query.data?.awaiting_sale ?? [], [query.data]);
  return {
    ...query,
    allowed,
    isOnline,
    storeId,
    pending,
    pendingCount: pending.length,
    hasMore: Boolean(query.data?.has_more),
    awaitingSale,
  };
}

export function formatPendingBadge(count: number, hasMore: boolean): string {
  return hasMore || count > 50 ? "50+" : String(count);
}
