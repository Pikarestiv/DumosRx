import { formatDateSafe } from "@/lib/utils/date-utils";
import type { SyncCommandRow } from "@/lib/types/admin-platform";
import type {
  SyncDeviceRecords,
  SyncDeviceRow,
  SyncDeviceStock,
  SyncDeviceVerdict,
  SyncDeviceWaiting,
} from "@/lib/types/admin-sync-devices";

export type CellTone = "red" | "amber" | "green" | "neutral" | "muted";

export interface Cell {
  text: string;
  tone: CellTone;
}

export const OLD_CLIENT_STUCK_CAP = 50;

const UNITS_EPSILON = 0.0005;

const ROW_NOUNS = new Map([
  ["sales", "sale"],
  ["sale_items", "sale line"],
  ["stock_movements", "stock movement"],
]);

const SHARED_VERDICTS = new Map<SyncDeviceVerdict, Cell>([
  ["agrees", { text: "Match", tone: "green" }],
  ["after_it_sends", { text: "After it sends", tone: "muted" }],
  ["not_comparable", { text: "Old report", tone: "muted" }],
  ["not_measured", { text: "Not reported", tone: "muted" }],
]);

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}

export function deviceName(device: Pick<SyncDeviceRow, "device_label">): string {
  return device.device_label ?? "Unnamed device";
}

export function stuckCountText(waiting: Pick<SyncDeviceWaiting, "stuck_count" | "truncated">): string {
  return waiting.stuck_count === OLD_CLIENT_STUCK_CAP && !waiting.truncated
    ? "50 or more"
    : waiting.stuck_count.toLocaleString();
}

export function waitingCell(waiting: SyncDeviceWaiting | null): Cell {
  if (!waiting) return { text: "Not reported", tone: "muted" };
  if (waiting.stuck_count > 0) return { text: `${stuckCountText(waiting)} stuck`, tone: "red" };
  if (waiting.queue_depth > 0) return { text: `${waiting.queue_depth.toLocaleString()} waiting`, tone: "neutral" };
  return { text: "Nothing", tone: "muted" };
}

export function rowDifference(delta: number, noun: string, many?: string): string {
  return `${plural(Math.abs(delta), noun, many)} ${delta < 0 ? "behind" : "ahead"}`;
}

export function recordsCell(records: SyncDeviceRecords): Cell {
  const shared = SHARED_VERDICTS.get(records.verdict);
  if (shared) return shared;

  const tone: CellTone = records.verdict === "amber" ? "amber" : "neutral";
  const off = records.tables.filter((table) => table.verdict !== "agrees");
  if (off.length === 1 && off[0].row_delta !== 0) {
    return { text: rowDifference(off[0].row_delta, ROW_NOUNS.get(off[0].table) ?? "record"), tone };
  }

  const count = Math.max(off.length, 1);
  return { text: `${plural(count, "table")} ${tone === "neutral" ? "behind" : count === 1 ? "differs" : "differ"}`, tone };
}

export function unitsDifference(delta: number): string {
  const amount = Math.abs(delta);
  const shown = Number.isInteger(amount) ? amount : Number(amount.toFixed(3));
  return `${plural(shown, "unit")} ${delta > 0 ? "more" : "fewer"}`;
}

export function batchesDifference(delta: number): string {
  return `${plural(Math.abs(delta), "batch", "batches")} ${delta > 0 ? "more" : "fewer"}`;
}

export function hasUnitDifference(stock: SyncDeviceStock): boolean {
  return Math.abs(stock.quantity_delta ?? 0) > UNITS_EPSILON;
}

export function stockCell(stock: SyncDeviceStock): Cell {
  const shared = SHARED_VERDICTS.get(stock.verdict);
  if (shared) return shared;

  const tone: CellTone = stock.verdict === "red" ? "red" : "amber";
  if (hasUnitDifference(stock)) return { text: unitsDifference(stock.quantity_delta ?? 0), tone };
  if (stock.batch_delta) return { text: batchesDifference(stock.batch_delta), tone };
  return { text: "Differs", tone };
}

function shortSha(sha: string | null | undefined): string | null {
  const clean = sha?.trim().toLowerCase();
  return clean && clean !== "local" ? clean.slice(0, 8) : null;
}

export function appCell(appVersion: string | null, buildSha: string | null, latestSha: string | null | undefined): Cell & { note: string | null } {
  const text = appVersion?.trim() ? `v${appVersion.trim()}` : "Unknown";
  const device = shortSha(buildSha);
  const latest = shortSha(latestSha);
  const older = Boolean(device && latest && device !== latest);
  return { text, tone: older ? "amber" : "neutral", note: older ? "Older build" : null };
}

export const CELL_TONE = new Map<CellTone, string>([
  ["red", "font-semibold text-rose-700 dark:text-rose-400"],
  ["amber", "font-semibold text-amber-700 dark:text-amber-400"],
  ["green", "font-semibold text-emerald-700 dark:text-emerald-400"],
  ["neutral", "font-medium text-slate-900 dark:text-slate-100"],
  ["muted", "text-slate-500 dark:text-slate-400"],
]);

export function reportRequestNote(commands: SyncCommandRow[] | undefined, deviceId: string): string | null {
  const latest = (commands ?? []).find((command) => command.device_id === deviceId && command.action === "send_device_report");
  switch (latest?.status) {
    case "pending":
      return "Asked to report, sends on its next sync";
    case "sent":
      return "Building its report";
    case "applied":
      return `Report received ${formatDateSafe(latest.acted_at, "dd/MM/yyyy HH:mm", "")}`.trim();
    case "refused":
    case "failed":
      return latest.result ?? "Could not send its report";
    case undefined:
    default:
      return null;
  }
}
