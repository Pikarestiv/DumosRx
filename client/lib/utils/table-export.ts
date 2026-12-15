import type { StaffSummary } from "@/lib/db/queries/analytics-insights";
import type { FleetStore } from "@/lib/types/store";

export type ExportCell = string | number;

function escapeCsv(value: ExportCell) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function rowsToCsv(headers: string[], rows: Record<string, ExportCell>[]): string {
  return [headers, ...rows.map((row) => headers.map((h) => row[h] ?? ""))].map((line) => line.map(escapeCsv).join(",")).join("\n");
}

export const STAFF_EXPORT_HEADERS = ["Staff", "Sales", "Total", "Average", "Refunds", "Discounts", "Paid out"];

export function staffExportRows(staff: StaffSummary[], money: (value: number) => ExportCell): Record<string, ExportCell>[] {
  return staff.map((s) => ({
    Staff: s.name || "Unnamed staff",
    Sales: s.sales,
    Total: money(s.total),
    Average: money(s.sales > 0 ? s.total / s.sales : 0),
    Refunds: money(s.refunds),
    Discounts: money(s.discounts),
    "Paid out": money(s.paidOut),
  }));
}

export const FLEET_EXPORT_HEADERS = ["Branch", "Status", "Last Sync", "Total Sales"];

export function fleetExportRows(stores: FleetStore[]): Record<string, ExportCell>[] {
  return stores.map((store) => ({
    Branch: store.name,
    Status: store.status ?? "unknown",
    "Last Sync": store.lastSync ?? "—",
    "Total Sales": store.sales ? (store.status === "online" ? store.sales : `${store.sales} (as of its last sync)`) : "Not synced",
  }));
}
