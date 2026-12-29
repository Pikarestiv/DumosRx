import { formatDateSafe } from "@/lib/utils/date-utils";
import { syncReasonName, syncTableName } from "@/lib/admin/sync-reasons";
import {
  batchesDifference,
  deviceName,
  hasUnitDifference,
  plural,
  recordsCell,
  stuckCountText,
  unitsDifference,
} from "@/lib/admin/sync-device-cells";
import type { StoreSyncDevices, SyncDeviceRow, SyncDeviceWaiting, SyncStuckItem } from "@/lib/types/admin-sync-devices";

export interface StuckNeed {
  kind: "stuck";
  key: string;
  title: string;
  body: string;
  device: SyncDeviceRow;
  item: SyncStuckItem | null;
}

export interface StockNeed {
  kind: "stock" | "records";
  key: string;
  tone: "danger" | "warning";
  title: string;
  body: string;
  deviceIds: string[];
  askLabel: string;
}

export type SyncNeed = StuckNeed | StockNeed;

export type SyncNeedsYou =
  | { kind: "needs"; items: SyncNeed[] }
  | { kind: "all_good"; title: string; body: string }
  | null;

export function refusalTime(at: string, now: Date): string {
  const sameDay = formatDateSafe(at, "yyyy-MM-dd", "") === formatDateSafe(now, "yyyy-MM-dd", "-");
  return formatDateSafe(at, sameDay ? "HH:mm" : "dd/MM/yyyy HH:mm", "");
}

function firstRefusal(items: SyncStuckItem[]): string | null {
  const times = items.map((item) => item.first_refused_at).filter((at): at is string => Boolean(at)).sort();
  return times[0] ?? null;
}

function stuckNeed(device: SyncDeviceRow, waiting: SyncDeviceWaiting, now: Date): StuckNeed {
  const item = waiting.stuck_items[0] ?? null;
  const since = firstRefusal(waiting.stuck_items);
  const count = stuckCountText(waiting);
  const title = `${deviceName(device)}: ${count} ${waiting.stuck_count === 1 ? "change" : "changes"} stuck${since ? ` since ${refusalTime(since, now)}` : ""}`;
  const reason = item
    ? `The server refuses a change to ${syncTableName(item.table_name).toLowerCase()}: ${syncReasonName(item.reason).toLowerCase()}.`
    : "The server is refusing some of its changes.";
  const others = waiting.queue_depth - waiting.stuck_count;
  const waitingLine = others > 0 ? ` ${plural(others, "other change")} ${others === 1 ? "was" : "were"} waiting to send at its last report.` : "";
  return {
    kind: "stuck",
    key: `stuck-${device.device_id}`,
    title,
    body: `${reason}${waitingLine} Nothing is lost: it's all saved on the device.`,
    device,
    item,
  };
}

function stockGroupTitle(devices: SyncDeviceRow[]): string {
  const stock = devices[0].stock;
  const subject = devices.length === 1 ? `${deviceName(devices[0])} shows` : `${devices.length} devices show`;
  const difference = hasUnitDifference(stock) ? unitsDifference(stock.quantity_delta ?? 0) : batchesDifference(stock.batch_delta ?? 0);
  return `${subject} ${difference} than the cloud`;
}

function stockGroupBody(devices: SyncDeviceRow[]): string {
  const noCost = devices.every(
    (device) => hasUnitDifference(device.stock) && device.stock.batch_delta === 0 && device.stock.value_delta === 0,
  );
  const more = (devices[0].stock.quantity_delta ?? 0) > 0;
  const catchingUp = devices.some((device) => device.records.verdict === "catching_up");
  const sentences = [
    noCost ? `Same number of batches and the same value, so the ${more ? "extra" : "missing"} units have no cost price.` : null,
    catchingUp
      ? `Ask for a new report first, as ${devices.length === 1 ? "this device" : "one of these devices"} is still catching up.`
      : null,
  ].filter(Boolean);
  return sentences.length > 0 ? sentences.join(" ") : "A new report shows whether it still differs.";
}

function askLabel(count: number): string {
  if (count === 1) return "Ask it to report";
  return count === 2 ? "Ask both to report" : `Ask all ${count} to report`;
}

function stockNeeds(devices: SyncDeviceRow[]): StockNeed[] {
  const groups = new Map<string, SyncDeviceRow[]>();
  for (const device of devices) {
    if (device.stock.verdict !== "red" && device.stock.verdict !== "amber") continue;
    const key = hasUnitDifference(device.stock)
      ? `units:${Number((device.stock.quantity_delta ?? 0).toFixed(3))}`
      : `batches:${device.stock.batch_delta ?? 0}`;
    groups.set(key, [...(groups.get(key) ?? []), device]);
  }
  return [...groups.entries()].map(([key, group]) => ({
    kind: "stock",
    key: `stock-${key}`,
    tone: group.some((device) => device.stock.verdict === "red") ? "danger" : "warning",
    title: stockGroupTitle(group),
    body: stockGroupBody(group),
    deviceIds: group.map((device) => device.device_id),
    askLabel: askLabel(group.length),
  }));
}

function againstCloud(text: string): string {
  if (text.endsWith("ahead")) return `${text} of the cloud`;
  return text.endsWith("behind") ? `${text} the cloud` : `${text} from the cloud`;
}

function recordsNeeds(devices: SyncDeviceRow[]): StockNeed[] {
  return devices
    .filter((device) => device.records.verdict === "amber" && device.stock.verdict !== "red" && device.stock.verdict !== "amber")
    .map((device) => ({
      kind: "records",
      key: `records-${device.device_id}`,
      tone: "warning",
      title: `${deviceName(device)}: ${againstCloud(recordsCell(device.records).text)}`,
      body: "Its records differed from the cloud at its last report. Compare it in Devices below, then ask for a new report.",
      deviceIds: [device.device_id],
      askLabel: askLabel(1),
    }));
}

function reportedWithin(devices: SyncDeviceRow[], now: Date): string {
  const oldest = Math.min(...devices.map((device) => new Date(device.last_report_at ?? 0).getTime()));
  const hours = Math.max(1, Math.ceil((now.getTime() - oldest) / 3_600_000));
  const subject = devices.length === 1 ? "The device" : `All ${devices.length} devices`;
  if (hours > 24 || Number.isNaN(hours)) return `${subject} ${devices.length === 1 ? "has" : "have"} reported.`;
  const window = hours === 1 ? "hour" : hours === 24 ? "day" : `${hours} hours`;
  return `${subject} reported in the last ${window}.`;
}

export function storeSyncNeedsYou(data: StoreSyncDevices | undefined, now: Date = new Date()): SyncNeedsYou {
  if (!data) return null;
  const stuck = data.devices.flatMap((device) => (device.waiting && device.waiting.stuck_count > 0 ? [stuckNeed(device, device.waiting, now)] : []));
  const items = [...stuck, ...stockNeeds(data.devices), ...recordsNeeds(data.devices)];
  if (items.length > 0) return { kind: "needs", items };
  if (data.summary.level !== "agrees" || data.devices.length === 0) return null;
  return {
    kind: "all_good",
    title: "Every device matches the cloud",
    body: `Nothing is stuck. ${reportedWithin(data.devices, now)}`,
  };
}
