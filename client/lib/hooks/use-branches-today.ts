"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { getDailyCloseData } from "@/lib/db/queries/sales";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useIsOnline } from "@/lib/hooks/use-online-orders";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { queryKeys } from "@/lib/query-keys";
import { getLocalTodayDate } from "@/lib/utils";
import {
  buildBranchRows,
  readBranchesTodayCache,
  writeBranchesTodayCache,
  type BranchesTodayCache,
  type BranchRow,
} from "@/lib/utils/branches-today";
import { daySalesTotals } from "@/lib/utils/sale-payment-parts";

const REFRESH_MS = 5 * 60_000;

export interface BranchesToday {
  visible: boolean;
  rows: BranchRow[];
  isLoading: boolean;
  isStale: boolean;
  offline: boolean;
  fetchedAt: string | null;
}

export function useBranchesToday(): BranchesToday {
  const { user, isCloudLinked } = useAuth();
  const { availableStores, activeStoreId, storeType } = useStore();
  const { canManageMultiStore } = useFeatureGate();
  const canViewReports = useHasPermission("view_reports");
  const isOnline = useIsOnline();
  const userId = user?.id ?? "";
  const visible = Boolean(userId) && canManageMultiStore && availableStores.length > 1 && canViewReports;

  const cached = useMemo(() => (visible ? readBranchesTodayCache(userId) : null), [visible, userId]);
  const cloud = useQuery<BranchesTodayCache>({
    ...queryKeys.fleet.branchesToday(userId),
    queryFn: async () => {
      const entry = { fetchedAt: new Date().toISOString(), data: await apiClient.getBranchesToday() };
      writeBranchesTodayCache(userId, entry);
      return entry;
    },
    enabled: visible && isOnline && isCloudLinked,
    initialData: cached ?? undefined,
    initialDataUpdatedAt: cached ? Date.parse(cached.fetchedAt) : undefined,
    staleTime: 60_000,
    refetchInterval: REFRESH_MS,
  });

  const today = getLocalTodayDate();
  const local = useQuery({
    ...queryKeys.dailyClose.data(today, undefined, false),
    queryFn: () => getDailyCloseData(today, storeType, undefined, { withItems: false }),
    enabled: visible,
  });
  const current = useMemo(() => {
    if (!local.data) return null;
    const totals = daySalesTotals(local.data.salesToday);
    return { count: totals.count, total: totals.total };
  }, [local.data]);

  const rows = useMemo(
    () => buildBranchRows(availableStores, activeStoreId, cloud.data?.data.branches, current),
    [availableStores, activeStoreId, cloud.data, current],
  );

  const offline = !isOnline || !isCloudLinked;
  const canFetch = !offline && !cloud.isError;
  const fetchedAt = cloud.data?.fetchedAt ?? null;
  return {
    visible,
    rows,
    isLoading: !cloud.data && canFetch,
    isStale: Boolean(fetchedAt) && !canFetch,
    offline,
    fetchedAt,
  };
}
