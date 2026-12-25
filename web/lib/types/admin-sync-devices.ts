import type { AdminStoreSyncState } from "./admin-store-detail";

export type SyncDeviceVerdict =
  | "red"
  | "amber"
  | "agrees"
  | "catching_up"
  | "after_it_sends"
  | "not_comparable"
  | "not_measured";

export interface SyncStuckItem {
  table_name: string;
  record_id: string;
  attempts: number;
  reason: string;
  operation?: string | null;
  first_refused_at?: string | null;
}

export interface SyncDeviceWaiting {
  queue_depth: number;
  stuck_count: number;
  stuck_items: SyncStuckItem[];
  truncated: boolean;
  oldest_queued_seconds: number | null;
  reported_at: string | null;
}

export interface SyncDeviceTable {
  table: string;
  device_rows: number;
  server_rows: number;
  row_delta: number;
  verdict: "agrees" | "syncing" | "behind" | "diverged";
}

export interface SyncDeviceRecords {
  verdict: SyncDeviceVerdict;
  reported_at?: string | null;
  tables: SyncDeviceTable[];
}

export interface SyncDeviceStock {
  verdict: SyncDeviceVerdict;
  reported_at?: string | null;
  device_quantity_sum?: number;
  server_quantity_sum?: number;
  quantity_delta?: number;
  device_batch_count?: number;
  server_batch_count?: number;
  batch_delta?: number;
  device_value_sum?: number | null;
  server_value_sum?: number | null;
  value_delta?: number | null;
}

export interface SyncDeviceRow {
  device_id: string;
  device_label: string | null;
  device_nickname: string | null;
  user_name: string | null;
  app_version: string | null;
  build_sha: string | null;
  last_report_at: string | null;
  waiting: SyncDeviceWaiting | null;
  records: SyncDeviceRecords;
  stock: SyncDeviceStock;
}

export interface StoreSyncDevices {
  summary: AdminStoreSyncState;
  devices: SyncDeviceRow[];
  stopped: SyncDeviceRow[];
}

export interface SyncReasonGroup {
  reason: string;
  count: number;
  tables: string[];
  last_at: string | null;
  device_id: string | null;
  device_label: string | null;
}
