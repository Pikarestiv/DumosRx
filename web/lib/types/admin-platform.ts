import type { PaginationMeta } from "./admin";
import type { SyncReasonGroup } from "./admin-sync-devices";

/**
 * Types for the platform-operations surfaces added in admin phases 4-6:
 * the migration runner, the trend series and the consolidated activity
 * feed. Split out of admin.ts to keep that file under the line limit.
 */
export interface PendingMigration {
  name: string;
  alters_existing_data: boolean;
}

export interface AdminMigrationStatus {
  status: "ok" | "unknown";
  pending: PendingMigration[];
  pending_count: number | null;
  last_batch: number | null;
  error: string | null;
}

export interface TrendPoint {
  bucket: string;
  values: Record<string, number>;
}

export interface TrendSeries {
  currencies: string[];
  points: TrendPoint[];
}

export interface AdminTrends {
  window: "30d" | "6m" | "12m";
  granularity: "day" | "month";
  cash_collected: TrendSeries;
  new_paid_subscriptions: TrendSeries;
  trial_starts: TrendSeries;
  store_signups: TrendSeries;
  churn: TrendSeries;
}

export type ActivityFeedType = "admin_action" | "sync_failure" | "subscription" | "payment";

export interface ActivityFeedEvent {
  id: string;
  type: ActivityFeedType;
  at: string;
  title: string;
  detail: string | null;
  store_id: string | null;
  derived: boolean;
}

export interface AdminActivityFeed {
  events: ActivityFeedEvent[];
  available_types: ActivityFeedType[];
  next_cursor: string | null;
}

/** A `null` rate means nothing has synced in the window — render it as such,
 * never as 0%. See web/AGENTS.md. */
export interface AdminSyncHealth {
  success_rate_today: string | null;
  success_rate_7d: string | null;
  failures_by_reason: Record<string, number>;
  worst_stores: Array<{ store_id: string; store_name: string | null; refused: number }>;
  orphaned_purchase_order_items?: number;
}

export interface SyncFailureRow {
  id: string;
  table_name: string;
  record_id: string | null;
  operation: string | null;
  reason: string;
  created_at: string | null;
  device_id?: string | null;
  device_label?: string | null;
  app_version?: string | null;
}

export interface AdminStoreSyncHealth {
  store_name: string | null;
  last_sync_at: string | null;
  daily: Array<{ date: string; accepted: number; refused: number; conflicted: number }>;
  reasons?: SyncReasonGroup[];
  failures: { data: SyncFailureRow[]; meta?: PaginationMeta };
}

export type SubscriptionBucket = "expiring" | "trials" | "lapsed" | "payments";

export interface SubscriptionWorklistRow {
  user_id: string;
  owner_name: string;
  email: string;
  store_id: string | null;
  store_name: string | null;
  store_currency?: string | null;
  plan: string | null;
  is_trial: boolean;
  end_date: string | null;
  attempts?: number;
  last_attempt_at?: string | null;
  last_status?: string;
  amount?: number;
  currency?: string;
}

export interface AdminSubscriptionWorklist {
  data: SubscriptionWorklistRow[];
  meta?: PaginationMeta;
}

/** `trial_conversion_rate` is null when no trials started in the window —
 * render it as unavailable, never 0% or 100%. See web/AGENTS.md. */
export interface AdminSubscriptionFigures {
  trials_started: number;
  trial_conversion_rate: string | null;
  lapsed_in_period: number;
  recovered_in_period: number;
  payment_mix: { success: number; failed: number; abandoned: number; pending: number };
  bucket_counts: Record<SubscriptionBucket, number>;
}


export interface DeviceStockReport {
  device_id: string;
  device_label: string | null;
  /** The operator-set name alone; `device_label` falls back to UA sniffing. */
  device_nickname?: string | null;
  app_version?: string | null;
  build_sha?: string | null;
  device_batch_count: number;
  device_quantity_sum: number;
  /** Null when the device's client predates the value fingerprint. */
  device_value_sum: number | null;
  server_batch_count: number;
  server_quantity_sum: number;
  server_value_sum: number | null;
  quantity_delta: number;
  batch_delta: number;
  /** Null whenever either side reported no value. */
  value_delta: number | null;
  /**
   * False when the device reported zero batches against a cloud that has
   * some — it holds no copy of this store (A-249), which is not a
   * disagreement. Absent on responses from before this shipped.
   */
  has_local_copy?: boolean;
  /** True once the snapshot is too old to describe a live device (A-252). */
  stale?: boolean;
  diverged: boolean;
  reported_at: string | null;
}

export interface StoreStockDivergence {
  measured: boolean;
  diverged_devices: number;
  devices: DeviceStockReport[];
}

export interface DeviceStuckItem {
  table_name: string;
  record_id: string;
  attempts: number;
  reason: string;
}

export interface DeviceQueueReport {
  device_id: string;
  device_label: string | null;
  app_version?: string | null;
  build_sha?: string | null;
  queue_depth: number;
  /** Optional: absent from a response served before this shipped. */
  oldest_queued_seconds?: number | null;
  delivered_ages?: DeliveredAges | null;
  stuck_count: number;
  stuck_items: DeviceStuckItem[];
  truncated: boolean;
  reported_at: string | null;
}

export interface StoreQueueState {
  measured: boolean;
  devices_with_stuck_items: number;
  devices: DeviceQueueReport[];
}

export interface DeliveredAges {
  under_1m: number;
  under_5m: number;
  under_1h: number;
  under_1d: number;
  over_1d: number;
}

export interface DeviceTableAgreementRow {
  table: string;
  device_rows: number;
  device_version_sum: number;
  device_pending: number;
  server_rows: number;
  server_version_sum: number;
  row_delta: number;
  version_delta: number;
  verdict: "agrees" | "syncing" | "behind" | "diverged";
}

export interface DeviceTableReport {
  device_id: string;
  device_label: string | null;
  device_nickname: string | null;
  app_version?: string | null;
  build_sha?: string | null;
  tables: DeviceTableAgreementRow[];
  diverged_tables: string[];
  has_local_copy: boolean;
  stale: boolean;
  diverged: boolean;
  reported_at: string | null;
}

export interface StoreTableAgreement {
  measured: boolean;
  diverged_devices: number;
  devices: DeviceTableReport[];
  unresolvable_category_products?: number;
}

export interface SyncCommandRow {
  id: string;
  device_id: string | null;
  action: string;
  table_name: string | null;
  record_id: string | null;
  status: string;
  result: string | null;
  issued_at: string | null;
  acted_at: string | null;
}
