"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { addSyncQueueChangeListener } from "@/lib/db/core";
import { readSyncActivity, SYNC_ACTIVITY_LIMIT } from "@/lib/db/queries/sync-activity";
import { resetSyncBackoff } from "@/lib/db/sync-queue";
import { isSyncing } from "@/lib/db/sync-engine";
import { readLastDelivery } from "@/lib/db/sync-engine/delivery-age";
import { queryKeys } from "@/lib/query-keys";
import {
  groupSyncActivity,
  toSyncActivityItem,
  type SyncActivityGroup,
  type SyncActivityItem,
} from "@/lib/utils/sync-activity";

const REFRESH_MS = 3000;
const JUST_NOW_MS = 5 * 60_000;

export interface SyncActivitySummary {
  pending: number;
  syncing: number;
  retrying: number;
  stuck: number;
  syncedJustNow: number;
}

export interface SyncActivityState {
  isLoading: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  total: number;
  shown: number;
  limit: number;
  summary: SyncActivitySummary;
  groups: SyncActivityGroup[];
  retry: (item: SyncActivityItem) => Promise<void>;
  syncNow: () => void;
}

function subscribeOnline(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

export function useSyncActivity(onSyncNow: () => void): SyncActivityState {
  const isOnline = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const { data, isLoading, refetch } = useQuery({
    ...queryKeys.sync.activity(),
    queryFn: async () => {
      const readAt = Date.now();
      return {
        snapshot: await readSyncActivity(new Date(readAt)),
        engineSyncing: isSyncing(),
        delivery: readLastDelivery(),
        readAt,
      };
    },
    refetchInterval: REFRESH_MS,
  });

  useEffect(() => addSyncQueueChangeListener(() => void refetch()), [refetch]);

  const engineSyncing = data?.engineSyncing ?? false;
  const items = useMemo(
    () => (data ? data.snapshot.rows.map((row) => toSyncActivityItem(row, engineSyncing, data.readAt)) : []),
    [data, engineSyncing],
  );

  const counts = data?.snapshot.counts;
  const delivery = data?.delivery;
  const syncedJustNow = data && delivery && data.readAt - delivery.at < JUST_NOW_MS ? delivery.count : 0;
  const duePending = engineSyncing ? counts?.duePending ?? 0 : 0;
  const dueRetrying = engineSyncing ? counts?.dueRetrying ?? 0 : 0;

  const retry = useCallback(
    async (item: SyncActivityItem) => {
      await resetSyncBackoff(item.tableName, item.recordId);
      await refetch();
      if (isOnline) onSyncNow();
    },
    [isOnline, onSyncNow, refetch],
  );

  return {
    isLoading,
    isOnline,
    isSyncing: engineSyncing,
    total: counts?.total ?? 0,
    shown: items.length,
    limit: SYNC_ACTIVITY_LIMIT,
    summary: {
      pending: (counts?.pending ?? 0) - duePending,
      syncing: duePending + dueRetrying,
      retrying: (counts?.retrying ?? 0) - dueRetrying,
      stuck: counts?.stuck ?? 0,
      syncedJustNow,
    },
    groups: groupSyncActivity(items),
    retry,
    syncNow: onSyncNow,
  };
}
