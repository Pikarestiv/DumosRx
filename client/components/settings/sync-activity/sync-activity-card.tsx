"use client";

import { useSyncActivity } from "@/lib/hooks/use-sync-activity";
import { SyncActivityView } from "./sync-activity-view";

export function SyncActivityCard({ onSyncNow }: { onSyncNow: () => void }) {
  return <SyncActivityView state={useSyncActivity(onSyncNow)} />;
}
