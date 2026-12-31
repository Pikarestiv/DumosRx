import { formatDateSafe } from "@/lib/utils/date-utils";
import { syncTableName } from "@/lib/admin/sync-reasons";
import type { AdminStoreSyncHealth } from "@/lib/types/admin-platform";
import type { SyncReasonGroup } from "@/lib/types/admin-sync-devices";

const DAY_MS = 86_400_000;

export interface HistoryDay {
  date: string;
  label: string;
  accepted: number;
  refused: number;
  conflicted: number;
}

export function lastSevenDays(daily: AdminStoreSyncHealth["daily"], now: Date = new Date()): HistoryDay[] {
  const byDate = new Map(daily.map((day) => [day.date, day]));
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getTime() - index * DAY_MS).toISOString().slice(0, 10);
    const day = byDate.get(date);
    return {
      date,
      label: index === 0 ? "Today" : formatDateSafe(`${date}T12:00:00Z`, "EEE d", date),
      accepted: day?.accepted ?? 0,
      refused: day?.refused ?? 0,
      conflicted: day?.conflicted ?? 0,
    };
  });
}

export function refusalGroupLine(group: SyncReasonGroup, now: Date = new Date()): string {
  const tables = group.tables.map((table, index) => (index === 0 ? syncTableName(table) : syncTableName(table).toLowerCase())).join(", ");
  const from = group.device_id ? `, from ${group.device_label ?? "Unnamed device"}` : "";
  if (!group.last_at) return `${tables}${from}`;
  const last = new Date(group.last_at);
  const today = !Number.isNaN(last.getTime()) && last.toISOString().slice(0, 10) === now.toISOString().slice(0, 10);
  const when = today ? "today" : `on ${formatDateSafe(group.last_at, "EEE d", "")}`;
  return `${tables}${from}, last ${when} at ${formatDateSafe(group.last_at, "HH:mm", "")}`;
}

export function refusalsSummary(reasons: SyncReasonGroup[], stuckChanges: number): string | null {
  const total = reasons.reduce((sum, group) => sum + group.count, 0);
  if (total === 0) return "None in the last 7 days.";
  return stuckChanges === 0 ? `${total.toLocaleString()} in the last 7 days. Nothing is stuck now.` : null;
}
