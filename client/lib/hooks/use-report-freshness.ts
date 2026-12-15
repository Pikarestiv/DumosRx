"use client";

import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useSyncQueueCount } from "@/lib/hooks/use-sync-indicator-state";
import { describeReportFreshness, type ReportFreshness } from "@/lib/utils/report-run-description";
import { getLastSyncTime } from "@/lib/storage-keys";

export function useReportFreshness(): ReportFreshness | null {
  const hydrated = useHydrated();
  const pendingCount = useSyncQueueCount();
  if (!hydrated) return null;
  return describeReportFreshness({ lastSyncAt: getLastSyncTime(), pendingCount });
}
