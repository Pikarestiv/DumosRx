import { STORAGE_KEYS } from "@/lib/storage-keys";
import type { BranchesTodayResponse, BranchTodayEntry } from "@/lib/types/store";
import { readUserEntry, writeUserEntry } from "@/lib/utils/per-user-storage";

export const BRANCHES_SHOWN = 4;

export interface BranchesTodayCache {
  fetchedAt: string;
  data: BranchesTodayResponse;
}

export interface BranchRow {
  id: string;
  name: string;
  currency: string;
  isCurrent: boolean;
  figures: { count: number; total: number } | null;
  lastSyncAt: string | null;
}

export interface BranchStoreSource {
  id: string;
  name: string;
  currency?: string | null;
}

export function readBranchesTodayCache(userId: string): BranchesTodayCache | null {
  const entry = readUserEntry<BranchesTodayCache>(STORAGE_KEYS.dashboardBranchesToday, userId);
  return entry && Array.isArray(entry.data?.branches) && entry.fetchedAt ? entry : null;
}

export function writeBranchesTodayCache(userId: string, cache: BranchesTodayCache): void {
  writeUserEntry(STORAGE_KEYS.dashboardBranchesToday, userId, cache);
}

export function buildBranchRows(
  stores: BranchStoreSource[],
  currentId: string | null,
  cloud: BranchTodayEntry[] | undefined,
  current: { count: number; total: number } | null,
): BranchRow[] {
  const byId = new Map((cloud ?? []).map((entry) => [entry.store_id, entry]));
  const rows = stores.map((store): BranchRow => {
    const entry = byId.get(store.id);
    const isCurrent = store.id === currentId;
    return {
      id: store.id,
      name: store.name || entry?.name || "Unnamed branch",
      currency: entry?.currency || store.currency || "NGN",
      isCurrent,
      figures: isCurrent ? current : entry ? { count: entry.sales_count, total: entry.gross_sales } : null,
      lastSyncAt: entry?.last_sync_at ?? null,
    };
  });
  return rows.sort(
    (a, b) =>
      Number(b.isCurrent) - Number(a.isCurrent) ||
      (b.figures?.count ?? -1) - (a.figures?.count ?? -1) ||
      (b.figures?.total ?? 0) - (a.figures?.total ?? 0) ||
      a.name.localeCompare(b.name),
  );
}

export function shownBranchRows(rows: BranchRow[]): BranchRow[] {
  return rows.length > BRANCHES_SHOWN ? rows.slice(0, BRANCHES_SHOWN) : rows;
}

export function combinedTotal(rows: BranchRow[]): { total: number; currency: string } | null {
  if (rows.length === 0 || rows.some((row) => !row.figures)) return null;
  const currency = rows[0].currency;
  if (rows.some((row) => row.currency !== currency)) return null;
  return { currency, total: rows.reduce((sum, row) => sum + (row.figures?.total ?? 0), 0) };
}
