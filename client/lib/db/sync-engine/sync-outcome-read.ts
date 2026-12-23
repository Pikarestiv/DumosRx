import { STORAGE_KEYS } from "@/lib/storage-keys";

// The last sync ATTEMPT, not the last success.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-sync-engine-sync-outcome-L45
export interface SyncOutcome {
  at: string;
  success: boolean;
  pushed: number;
  pulled: number;
  reason: string | null;
}

export function readSyncOutcome(): SyncOutcome | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = localStorage.getItem(STORAGE_KEYS.lastSyncOutcome);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as SyncOutcome;
    return parsed?.at ? parsed : null;
  } catch {
    return null;
  }
}
