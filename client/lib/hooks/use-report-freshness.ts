"use client";

import { useSyncExternalStore } from "react";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useSyncQueueCount } from "@/lib/hooks/use-sync-indicator-state";
import { describeReportFreshness, type ReportFreshness } from "@/lib/utils/report-run-description";
import { getLastSyncTime } from "@/lib/storage-keys";
import { APP_EVENTS, onAppEvent } from "@/lib/events";

const subscribeToSyncs = (onChange: () => void) => onAppEvent(APP_EVENTS.syncCompleted, onChange);

export function useReportFreshness(): ReportFreshness | null {
  const hydrated = useHydrated();
  const pendingCount = useSyncQueueCount();
  const lastSyncAt = useSyncExternalStore(subscribeToSyncs, getLastSyncTime, () => null);
  if (!hydrated) return null;
  return describeReportFreshness({ lastSyncAt, pendingCount });
}
