import { escapeCsvCell } from "@/lib/utils";
import { downloadCsv } from "@/lib/admin-metrics-export";
import { fetchAllListRows } from "@/lib/admin-list-export";
import { storeChip } from "@/lib/admin/store-row-format";
import { storeListApiQuery, type StoreListFilters } from "@/lib/admin/store-list-filters";
import type { AdminStoreSummary } from "@/lib/types/admin";

const HEADER = ["ID", "Name", "Device ID", "Device name", "Owner", "Email", "Plan", "Status", "Date", "Store status", "Town", "Phone", "Sales, 30 days", "Stock at cost"];

export function downloadStoreFleetCsv(storeList: AdminStoreSummary[]): boolean {
  if (storeList.length === 0) return false;

  const csv = [
    HEADER,
    ...storeList.map((store) => [
      store.id,
      store.name,
      store.device_id ?? "",
      store.device_id ? store.device_label || "Unnamed device" : "",
      store.owner,
      store.email,
      store.plan,
      store.status,
      store.date,
      storeChip(store).label,
      store.location ?? "",
      store.owner_phone ?? "",
      store.sales_30d_amount ?? "",
      store.stock_at_cost ?? "",
    ]),
  ]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(","))
    .join("\n");

  downloadCsv(csv, `stores-export-${new Date().toISOString().split("T")[0]}.csv`);
  return true;
}

export async function exportAllStores(filters: Partial<StoreListFilters>): Promise<number> {
  const rows = await fetchAllListRows<AdminStoreSummary>("admin/stores/export", storeListApiQuery(filters));
  downloadStoreFleetCsv(rows);
  return rows.length;
}
