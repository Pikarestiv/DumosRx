import { toast } from "sonner";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { SyncFailureRow } from "@/lib/types/admin-platform";
import type { SyncDeviceRow, SyncStuckItem } from "@/lib/types/admin-sync-devices";

const NOT_RECORDED = "Not recorded";

interface CopyErrorFields {
  reason: string;
  table: string;
  recordId: string | null | undefined;
  deviceId: string | null | undefined;
  deviceLabel: string | null | undefined;
  appVersion: string | null | undefined;
  time: string | null | undefined;
}

export function copyErrorText(fields: CopyErrorFields): string {
  const device = fields.deviceId
    ? `${fields.deviceId} (${fields.deviceLabel ?? "Unnamed device"})`
    : NOT_RECORDED;
  return [
    `Reason: ${fields.reason}`,
    `Table: ${fields.table}`,
    `Record ID: ${fields.recordId || NOT_RECORDED}`,
    `Device ID: ${device}`,
    `App version: ${fields.appVersion?.trim() || NOT_RECORDED}`,
    `Time: ${formatDateSafe(fields.time, "dd/MM/yyyy HH:mm", NOT_RECORDED)}`,
  ].join("\n");
}

export function stuckItemErrorText(device: SyncDeviceRow, item: SyncStuckItem): string {
  return copyErrorText({
    reason: item.reason,
    table: item.table_name,
    recordId: item.record_id,
    deviceId: device.device_id,
    deviceLabel: device.device_label,
    appVersion: device.app_version,
    time: item.first_refused_at ?? device.waiting?.reported_at,
  });
}

export function refusalErrorText(row: SyncFailureRow): string {
  return copyErrorText({
    reason: row.reason,
    table: row.table_name,
    recordId: row.record_id,
    deviceId: row.device_id,
    deviceLabel: row.device_label,
    appVersion: row.app_version,
    time: row.created_at,
  });
}

export async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copied");
  } catch {
    toast.error("Could not copy. Select the text and copy it instead.");
  }
}
