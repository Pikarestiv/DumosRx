"use client";

import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  readQueuedChanges,
  readRecordDetails,
  readTypeGroups,
  TYPE_GROUPING_THRESHOLD,
  type SyncActivityRow,
  type TypeGroupRow,
} from "@/lib/db/queries/sync-activity";
import { resetSyncBackoff } from "@/lib/db/sync-queue";
import { readRecentDeliveries } from "@/lib/db/sync-engine/delivery-age";
import { queryKeys } from "@/lib/query-keys";
import { queuedState, type QueuedState } from "@/lib/utils/sync-activity";
import { classifyFailure, RETRY_COPY } from "@/lib/utils/sync-failure";
import { useQueueChangeRefetch } from "./use-sync-summary";
import { useSharedNow } from "./use-shared-now";

const JUST_SYNCED_SHOWN = 20;
const HIDDEN_DELIVERIES = new Set(["audit_logs", "feedback", "sale_items", "sale_item_batches", "sale_services"]);

export interface OnTheWayRow extends SyncActivityRow {
  state: Exclude<QueuedState, "stuck">;
  retryNote: string | null;
  nextTryInSeconds: number | null;
}

export interface SyncActivityLists {
  rows: OnTheWayRow[];
  typeGroups: TypeGroupRow[] | null;
  openType: string | null;
  setOpenType: (table: string | null) => void;
  justSynced: Array<SyncActivityRow & { delivered_at: number }>;
  retry: (row: OnTheWayRow) => Promise<void>;
  isLoading: boolean;
}

/** Rows load only while Data & sync is open; the badge never pays for them. */
export function useSyncActivityLists(visibleCount: number, engineSyncing: boolean, online: boolean, onSyncNow: () => void): SyncActivityLists {
  const now = useSharedNow();
  const [openType, setOpenType] = useState<string | null>(null);
  const grouped = visibleCount > TYPE_GROUPING_THRESHOLD && !openType;
  const deliveries = readRecentDeliveries();
  const deliveryKey = deliveries.length ? deliveries[0].delivered_at : 0;

  const { data, isLoading, refetch } = useQuery({
    ...queryKeys.sync.activity(),
    queryKey: [...queryKeys.sync.activity().queryKey, grouped, openType, deliveryKey],
    queryFn: async () => {
      const shown = deliveries.filter((d) => !HIDDEN_DELIVERIES.has(d.table_name)).slice(0, JUST_SYNCED_SHOWN);
      const [rows, typeGroups, details] = await Promise.all([
        grouped ? Promise.resolve([]) : readQueuedChanges(openType ?? undefined),
        grouped ? readTypeGroups() : Promise.resolve(null),
        readRecordDetails(shown),
      ]);
      const byKey = new Map(details.map((detail) => [`${detail.table_name}:${detail.record_id}`, detail]));
      const justSynced = shown.map((d, i) => ({
        record_name: null,
        amount: null,
        item_count: null,
        quantity: null,
        movement_type: null,
        staff_name: null,
        ...byKey.get(`${d.table_name}:${d.record_id}`),
        ...d,
        id: -1 - i,
        created_at: null,
        retry_count: 0,
        next_retry_at: null,
        last_error: null,
      }));
      return { rows, typeGroups, justSynced };
    },
  });
  useQueueChangeRefetch(refetch);

  const rows = useMemo(() => {
    const live: OnTheWayRow[] = [];
    for (const row of data?.rows ?? []) {
      const state = queuedState(row, engineSyncing, now);
      if (state === "stuck") continue;
      const verdict = classifyFailure(row.last_error, row.retry_count);
      const nextTry = row.next_retry_at ? Date.parse(row.next_retry_at) : NaN;
      live.push({
        ...row,
        state,
        retryNote: verdict ? RETRY_COPY.get(verdict.cause) ?? null : null,
        nextTryInSeconds: Number.isFinite(nextTry) && nextTry > now ? Math.ceil((nextTry - now) / 1000) : null,
      });
    }
    const rank = (r: OnTheWayRow) => (r.state === "sending" ? 0 : r.state === "waiting" ? 1 : 2);
    return live.sort((a, b) => rank(a) - rank(b));
  }, [data, engineSyncing, now]);

  const retry = useCallback(
    async (row: OnTheWayRow) => {
      await resetSyncBackoff(row.table_name, row.record_id);
      await refetch();
      if (online) onSyncNow();
    },
    [online, onSyncNow, refetch],
  );

  return {
    rows,
    typeGroups: data?.typeGroups ?? null,
    openType,
    setOpenType,
    justSynced: data?.justSynced ?? [],
    retry,
    isLoading,
  };
}
