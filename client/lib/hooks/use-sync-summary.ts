"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { addSyncQueueChangeListener } from "@/lib/db/core";
import { isSyncing } from "@/lib/db/sync-engine";
import { readSyncOutcome } from "@/lib/db/sync-engine/sync-outcome-read";
import { useStore } from "@/lib/context/store-context";
import { useAuth } from "@/lib/context/auth-context";
import { queryKeys } from "@/lib/query-keys";
import { getAuthToken, getLastSyncTime } from "@/lib/storage-keys";
import { formatDateSafe, formatDistanceSafe } from "@/lib/utils/date-utils";
import { buildStuckCards, stuckRecordCount, type StuckCard } from "@/lib/utils/sync-activity";
import { deriveSyncHeadline, nextScheduledSync, PLAN_REFUSALS, type PlanRefusal, type SyncHeadline } from "@/lib/utils/sync-headline";
import { useHasPermission } from "./use-permissions";
import { useSharedNow } from "./use-shared-now";

const BURST_MS = 250;
const UNREACHABLE_REASONS = new Set(["network", "other", "server_error", "store_refused"]);

function subscribeOnline(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

const UNCOUNTED_TABLES = new Set(["audit_logs"]);

export function isCountedQueueChange(tables: string[]): boolean {
  return tables.length === 0 || tables.some((table) => !UNCOUNTED_TABLES.has(table));
}

export function useQueueChangeRefetch(refetch: () => unknown): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = addSyncQueueChangeListener((tables) => {
      if (timer || !isCountedQueueChange(tables)) return;
      timer = setTimeout(() => {
        timer = null;
        void refetch();
      }, BURST_MS);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [refetch]);
}

export const formatAgo = (iso: string | null) => (iso ? `${formatDistanceSafe(iso)} ago` : "a while ago");

export interface SyncSummaryState {
  headline: SyncHeadline;
  planRefusal: PlanRefusal | null;
  cards: StuckCard[];
  online: boolean;
  syncing: boolean;
  visible: number;
  stuckChanges: number;
  lastSentAt: string | null;
  lastReceivedAt: string | null;
  refetch: () => unknown;
}

export interface SyncSummaryOptions {
  syncingOverride?: boolean;
  failedOverride?: boolean;
  sessionEndedOverride?: boolean;
}

export function useSyncSummary(options: SyncSummaryOptions = {}): SyncSummaryState {
  const now = useSharedNow();
  const online = useOnline();
  const { storeProfile } = useStore();
  const { isImpersonating } = useAuth();
  const canManageBilling = useHasPermission("manage_billing");
  const { data, refetch } = useQuery({ ...queryKeys.sync.summary(), queryFn: async () => (await import("@/lib/db/queries/sync-activity")).readSyncSummary() });
  useQueueChangeRefetch(refetch);

  const engineSyncing = options.syncingOverride || isSyncing();
  const visible = data?.visible ?? 0;
  const [run, setRun] = useState({ active: engineSyncing, total: visible });
  if (run.active !== engineSyncing) setRun({ active: engineSyncing, total: visible });

  const cards = useMemo(() => buildStuckCards(data?.failures ?? [], formatAgo), [data]);
  const outcome = readSyncOutcome();
  const lastSync = getLastSyncTime();
  const stuckChanges = stuckRecordCount(cards);
  const total = Math.max(run.total, visible);
  const planRefusal = outcome && !outcome.success && PLAN_REFUSALS.has(outcome.reason ?? "") ? (outcome.reason as PlanRefusal) : null;

  const headline = deriveSyncHeadline({
    impersonating: isImpersonating,
    linked: !!getAuthToken(),
    sessionEnded: !!options.sessionEndedOverride || (!!outcome && !outcome.success && outcome.reason === "unauthenticated") || cards.some((c) => c.cause === "session"),
    stuckCards: cards.filter((c) => c.cause !== "session").length,
    stuckChanges,
    online,
    syncing: engineSyncing,
    progress: engineSyncing ? { total, sent: Math.max(0, total - visible) } : null,
    planRefusal,
    canManageBilling,
    lastAttemptFailed: !!options.failedOverride || (!!outcome && !outcome.success && UNREACHABLE_REASONS.has(outcome.reason ?? "other")),
    visible,
    queued: data?.queued ?? 0,
    nextSyncAt: nextScheduledSync(lastSync, storeProfile?.auto_sync_enabled === 1, Number(storeProfile?.auto_sync_interval ?? 0), now),
    formatTime: (iso) => formatDateSafe(iso, "HH:mm", ""),
  });

  return {
    headline,
    planRefusal,
    cards,
    online,
    syncing: engineSyncing,
    visible,
    stuckChanges,
    lastSentAt: lastSync,
    lastReceivedAt: data?.lastReceivedAt ?? null,
    refetch,
  };
}
