import { formatTableLabel } from "@/components/activity-log/describe-activity";
import { capitalizeWords } from "@/lib/hooks/use-uppercase-display";
import { canonicaliseReason, STUCK_AFTER_ATTEMPTS } from "@/lib/db/sync-engine/queue-state";
import type { SyncActivityRow } from "@/lib/db/queries/sync-activity";

export type SyncItemStatus = "pending" | "syncing" | "retrying" | "stuck";

export interface SyncActivityItem {
  key: string;
  tableName: string;
  recordId: string;
  label: string;
  operation: string;
  createdAt: string | null;
  attempts: number;
  status: SyncItemStatus;
  blocked: boolean;
  retryable: boolean;
  error: string | null;
}

export interface SyncActivityGroup {
  tableName: string;
  title: string;
  items: SyncActivityItem[];
}

const BLOCKING_REASONS = new Set([
  "forbidden",
  "permission_denied",
  "unsupported_operation",
  "quantity_received_exceeds_ordered",
  "draft_locked",
  "online_order_duplicate",
  "email_in_use",
  "server_error",
]);

const REASON_COPY = new Map<string, string>([
  ["forbidden", "The cloud says this account is not allowed to change this record."],
  ["permission_denied", "Your role does not have permission to make this change."],
  ["unsupported_operation", "The cloud does not accept this kind of change for this record."],
  ["quantity_received_exceeds_ordered", "More was received than the purchase order allows."],
  ["draft_locked", "The purchase order is locked while it is being edited elsewhere."],
  ["online_order_duplicate", "This online order was already recorded."],
  ["version_conflict", "Someone changed this record more recently, so the cloud kept their version."],
  ["stale_timestamp", "A newer copy of this record is already in the cloud."],
  ["email_in_use", "That email is already used by another staff account."],
  ["sync_disabled", "Sync is switched off for this store."],
  ["sync_throttled", "Your plan limits how often this device can sync. It will try again later."],
  ["store_limit_exceeded", "The store has reached a plan limit."],
  ["schema_mismatch", "This device needs an app update before it can send this change."],
  [
    "server_error",
    "The cloud refused to save this change because it conflicts with data already stored there.",
  ],
]);

const UNKNOWN_FAILURE = "The last attempt did not get through. It will try again automatically.";

export function friendlySyncError(raw: string | null): string | null {
  if (!raw) return null;
  return REASON_COPY.get(canonicaliseReason(raw)) ?? UNKNOWN_FAILURE;
}

function isBlockingReason(raw: string | null): boolean {
  return !!raw && BLOCKING_REASONS.has(canonicaliseReason(raw));
}

function shortId(id: string): string {
  return id.length > 8 ? id.slice(0, 8) : id;
}

function recordLabel(row: SyncActivityRow): string {
  const noun = formatTableLabel(row.table_name);
  const name = row.record_name?.trim();
  if (row.table_name === "sales") return `Sale #${name || shortId(row.record_id)}`;
  return name ? `${noun}: ${capitalizeWords(name)}` : `${noun} ${shortId(row.record_id)}`;
}

function statusOf(row: SyncActivityRow, engineSyncing: boolean, now: number): SyncItemStatus {
  if (row.retry_count >= STUCK_AFTER_ATTEMPTS) return "stuck";
  const nextRetry = row.next_retry_at ? Date.parse(row.next_retry_at) : NaN;
  const due = !Number.isFinite(nextRetry) || nextRetry <= now;
  if (engineSyncing && due) return "syncing";
  return row.retry_count > 0 ? "retrying" : "pending";
}

export function toSyncActivityItem(
  row: SyncActivityRow,
  engineSyncing: boolean,
  now = Date.now(),
): SyncActivityItem {
  const status = statusOf(row, engineSyncing, now);
  const blocked = status === "stuck" && isBlockingReason(row.last_error);

  return {
    key: String(row.id),
    tableName: row.table_name,
    recordId: row.record_id,
    label: recordLabel(row),
    operation: row.operation,
    createdAt: row.created_at,
    attempts: row.retry_count,
    status,
    blocked,
    retryable: (status === "retrying" || status === "stuck") && !blocked,
    error: friendlySyncError(row.last_error),
  };
}

export function groupSyncActivity(items: SyncActivityItem[]): SyncActivityGroup[] {
  const groups = new Map<string, SyncActivityGroup>();

  for (const item of items) {
    const group = groups.get(item.tableName) ?? {
      tableName: item.tableName,
      title: formatTableLabel(item.tableName),
      items: [],
    };
    group.items.push(item);
    groups.set(item.tableName, group);
  }

  return Array.from(groups.values());
}

export const OPERATION_LABELS = new Map([
  ["INSERT", "New"],
  ["UPDATE", "Edit"],
  ["DELETE", "Delete"],
]);
