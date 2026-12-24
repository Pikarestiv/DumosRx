import { escapeCsvCell } from "@/lib/utils";
import { downloadCsv } from "@/lib/admin-metrics-export";
import { fetchAllListRows } from "@/lib/admin-list-export";
import { adminStoresQuery, type AdminStoreListFilters } from "@/lib/api/admin-hooks-stores";
import type { AdminStoreSummary } from "@/lib/types/admin";

const HEADER = ["ID", "Name", "Device ID", "Device name", "Owner", "Email", "Plan", "Status", "Date"];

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
    ]),
  ]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(","))
    .join("\n");

  downloadCsv(csv, `stores-export-${new Date().toISOString().split("T")[0]}.csv`);
  return true;
}

export async function exportAllStores(filters: AdminStoreListFilters): Promise<number> {
  const rows = await fetchAllListRows<AdminStoreSummary>("admin/stores/export", adminStoresQuery(1, filters));
  downloadStoreFleetCsv(rows);
  return rows.length;
}
