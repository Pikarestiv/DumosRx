"use client";

import { formatStoreMoney } from "@/lib/admin/store-row-format";
import { syncReasonName, syncTableName } from "@/lib/admin/sync-reasons";
import { deviceName, plural } from "@/lib/admin/sync-device-cells";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { SyncDeviceRow } from "@/lib/types/admin-sync-devices";
import { StuckItemActions } from "./stuck-item-actions";

const HOUR_MS = 3_600_000;

interface CompareRow {
  label: string;
  device: string;
  cloud: string;
  difference: string;
}

function moreOrFewer(delta: number): string {
  if (Math.abs(delta) < 0.0005) return "Same";
  return `${Number(Math.abs(delta).toFixed(3)).toLocaleString()} ${delta > 0 ? "more" : "fewer"}`;
}

function compareRows(device: SyncDeviceRow, currency: string): CompareRow[] {
  const rows: CompareRow[] = device.records.tables.map((table) => ({
    label: syncTableName(table.table),
    device: table.device_rows.toLocaleString(),
    cloud: table.server_rows.toLocaleString(),
    difference: table.row_delta === 0 ? "Same" : `${Math.abs(table.row_delta).toLocaleString()} ${table.row_delta < 0 ? "behind" : "ahead"}`,
  }));
  const { stock } = device;
  if (stock.device_quantity_sum !== undefined && stock.server_quantity_sum !== undefined) {
    rows.push({
      label: "Units in stock",
      device: stock.device_quantity_sum.toLocaleString(),
      cloud: stock.server_quantity_sum.toLocaleString(),
      difference: moreOrFewer(stock.quantity_delta ?? 0),
    });
  }
  if (stock.device_batch_count !== undefined && stock.server_batch_count !== undefined) {
    rows.push({
      label: "Batches",
      device: stock.device_batch_count.toLocaleString(),
      cloud: stock.server_batch_count.toLocaleString(),
      difference: moreOrFewer(stock.batch_delta ?? 0),
    });
  }
  if (typeof stock.device_value_sum === "number" && typeof stock.server_value_sum === "number") {
    rows.push({
      label: "Stock at cost",
      device: formatStoreMoney(stock.device_value_sum, currency),
      cloud: formatStoreMoney(stock.server_value_sum, currency),
      difference: stock.value_delta ? `${formatStoreMoney(Math.abs(stock.value_delta), currency)} ${stock.value_delta > 0 ? "more" : "less"}` : "Same",
    });
  }
  return rows;
}

function caption(device: SyncDeviceRow): string | null {
  const records = device.records.reported_at;
  const stock = device.stock.reported_at;
  if (!records || !stock) return null;
  if (Math.abs(new Date(records).getTime() - new Date(stock).getTime()) <= HOUR_MS) return null;
  return `Records reported ${formatDateSafe(records, "dd/MM/yyyy HH:mm", "")}, stock reported ${formatDateSafe(stock, "dd/MM/yyyy HH:mm", "")}. Compare each against its own time.`;
}

export function SyncDeviceCompare({ storeId, device, currency }: { storeId: string; device: SyncDeviceRow; currency: string }) {
  const rows = compareRows(device, currency);
  const note = caption(device);
  const costsDiffer = device.stock.verdict === "agrees" && Boolean(device.stock.value_delta);
  const waiting = device.waiting;
  const stuck = waiting?.stuck_items ?? [];

  return (
    <div className="max-w-3xl space-y-3 rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
      {rows.length > 0 && (
        <table className="w-full text-sm">
          <caption className="sr-only">{`${deviceName(device)} compared with the cloud`}</caption>
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300">
              <th scope="col" className="py-2 pr-3 font-semibold">{`${deviceName(device)}, when it reported`}</th>
              <th scope="col" className="py-2 pr-3 text-right font-semibold">Device</th>
              <th scope="col" className="py-2 pr-3 text-right font-semibold">Cloud</th>
              <th scope="col" className="py-2 text-right font-semibold">Difference</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-slate-200 last:border-b-0 dark:border-slate-700">
                <th scope="row" className="py-2 pr-3 text-left font-normal text-slate-900 dark:text-slate-100">{row.label}</th>
                <td className="py-2 pr-3 text-right tabular-nums">{row.device}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{row.cloud}</td>
                <td className={row.difference === "Same" ? "py-2 text-right text-slate-500 dark:text-slate-400" : "py-2 text-right font-semibold"}>{row.difference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {note && <p className="text-xs text-slate-500 dark:text-slate-400">{note}</p>}
      {costsDiffer && <p className="text-xs text-slate-500 dark:text-slate-400">Cost prices differ. Units and batches match, so stock is the same.</p>}
      {waiting && stuck.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {waiting.truncated ? `Stuck changes, first ${stuck.length} of ${plural(waiting.stuck_count, "change")}` : "Stuck changes"}
          </p>
          <ul className="mt-1 divide-y divide-slate-200 dark:divide-slate-700">
            {stuck.map((item) => (
              <li key={`${item.table_name}:${item.record_id}`} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-slate-900 dark:text-slate-100">{syncReasonName(item.reason)}</p>
                  <p className="break-all font-mono text-xs text-slate-500 dark:text-slate-400">{`${item.table_name} · ${item.record_id} · ${plural(item.attempts, "try", "tries")}`}</p>
                </div>
                <StuckItemActions storeId={storeId} deviceId={device.device_id} deviceLabel={device.device_label} item={item} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
