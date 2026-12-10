import { differenceInMinutes, formatDistanceStrict, isValid, parseISO } from "date-fns";
import { formatDateSafe } from "@/lib/utils/date-utils";

/** Same window the server's fleet stats use (DashboardService: synced in the last 30 minutes). */
export const ONLINE_WINDOW_MINUTES = 30;

export interface BranchSyncStatus {
  online: boolean;
  synced: string;
}

/** Status of a branch from the cloud `stores.last_sync_at`, which any device working as that branch updates on sync. */
export function branchSyncStatus(lastSyncAt: string | null | undefined, now: Date): BranchSyncStatus {
  const at = lastSyncAt ? parseISO(lastSyncAt) : null;
  if (!at || !isValid(at)) return { online: false, synced: "never synced" };
  const minutes = differenceInMinutes(now, at);
  const synced =
    minutes < 1
      ? "synced just now"
      : minutes < 24 * 60
        ? `synced ${formatDistanceStrict(at, now, { addSuffix: true })}`
        : `last synced ${formatDateSafe(lastSyncAt, "dd/MM/yyyy HH:mm", "")}`;
  return { online: minutes < ONLINE_WINDOW_MINUTES, synced };
}
