import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AdminStoreSyncState } from "@/lib/types/admin-store-detail";
import type { StoreSyncDevices, SyncDeviceRow, SyncDeviceWaiting } from "@/lib/types/admin-sync-devices";

export const NOW = new Date("2026-12-24T10:00:00Z");

export const summary = (over: Partial<AdminStoreSyncState> = {}): AdminStoreSyncState => ({
  level: "agrees",
  tone: "green",
  label: "Agrees",
  badge: null,
  counts: { stuck_changes: 0 },
  contact_at: "2026-12-24T09:55:00Z",
  last_sync_at: "2026-12-24T09:55:00Z",
  table_check_blind_spot: true,
  ...over,
});

export const waiting = (over: Partial<SyncDeviceWaiting> = {}): SyncDeviceWaiting => ({
  queue_depth: 0,
  stuck_count: 0,
  stuck_items: [],
  truncated: false,
  oldest_queued_seconds: null,
  reported_at: "2026-12-24T09:56:00Z",
  ...over,
});

export const compared = (sales: [number, number], verdict: "agrees" | "behind" | "diverged" = "agrees") => [
  { table: "sales", device_rows: sales[0], server_rows: sales[1], row_delta: sales[0] - sales[1], verdict },
  { table: "sale_items", device_rows: 8120, server_rows: 8120, row_delta: 0, verdict: "agrees" as const },
  { table: "stock_movements", device_rows: 11230, server_rows: 11230, row_delta: 0, verdict: "agrees" as const },
];

export const device = (id: string, over: Partial<SyncDeviceRow> = {}): SyncDeviceRow => ({
  device_id: id,
  device_label: `Till ${id.slice(-2)}`,
  device_nickname: null,
  user_name: "Chinedu Obi",
  app_version: "0.0.43",
  build_sha: "abcdef12",
  last_report_at: "2026-12-24T09:56:00Z",
  waiting: waiting(),
  records: { verdict: "agrees", reported_at: "2026-12-24T09:56:00Z", tables: compared([3098, 3098]) },
  stock: {
    verdict: "agrees",
    reported_at: "2026-12-24T09:56:00Z",
    device_quantity_sum: 12911,
    server_quantity_sum: 12911,
    quantity_delta: 0,
    device_batch_count: 1939,
    server_batch_count: 1939,
    batch_delta: 0,
  },
  ...over,
});

export const withMoney = (row: SyncDeviceRow, device: number, server: number): SyncDeviceRow => ({
  ...row,
  stock: { ...row.stock, device_value_sum: device, server_value_sum: server, value_delta: device - server },
});

export const stuckDevice = (id: string, over: Partial<SyncDeviceWaiting> = {}) =>
  device(id, {
    device_label: "Main till",
    waiting: waiting({
      queue_depth: 214,
      stuck_count: 120,
      truncated: true,
      stuck_items: [
        { table_name: "products", record_id: "3f2a91c4", attempts: 47, reason: "server_error", operation: "INSERT", first_refused_at: "2026-12-24T09:12:00Z" },
      ],
      ...over,
    }),
    records: { verdict: "after_it_sends", tables: compared([3098, 3098]) },
    stock: { verdict: "after_it_sends" },
  });

export const syncDevices = (over: Partial<StoreSyncDevices> = {}): StoreSyncDevices => ({
  summary: summary(),
  devices: [device("DRX-SAMPLE11")],
  stopped: [],
  ...over,
});

export function renderWithClient(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}
