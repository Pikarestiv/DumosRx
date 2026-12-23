import { apiClient } from "@/lib/api/client";
import { execute, logAction, query } from "@/lib/db/core";
import { atomically } from "@/lib/db/atomically";
import { softDelete } from "@/lib/db/base-helpers";
import { rewindPullWindow } from "@/lib/db/sync-engine/pull-window";
import { QUANTITY_ONLY_BATCH_KEYS } from "@/lib/db/sync-engine/pull-apply";
import type { DuplicateSaleEntry } from "@/lib/api/client-online-orders";
import { OFFLINE_MESSAGE, readApiFailure, refusalMessage } from "./claim-messages";
import { pushRecordedSale } from "./fulfilment";

export type PhantomRepairOutcome = { ok: true; rowCounts: Record<string, number> } | { ok: false; message: string };

const quantityOnlyKeys = new Set<string>(QUANTITY_ONLY_BATCH_KEYS);

function isQuantityOnlyPayload(payload: string | null): boolean {
  try {
    const parsed: unknown = JSON.parse(payload ?? "");
    return !!parsed && typeof parsed === "object" && Object.keys(parsed).every((key) => quantityOnlyKeys.has(key));
  } catch {
    return false;
  }
}

const ids = async (sql: string, params: string[]) => (await query<{ id: string }>(sql, params)).map((r) => r.id);
const placeholders = (list: string[]) => list.map(() => "?").join(", ");

// Refused duplicates the server knows about that this till still holds locally.
export async function findLocalPhantoms(storeId: string): Promise<DuplicateSaleEntry[]> {
  const { duplicates } = await apiClient.getDuplicateOnlineSales(storeId);
  const local: DuplicateSaleEntry[] = [];
  for (const entry of duplicates) {
    if ((await ids("SELECT id FROM sales WHERE id = ? AND _deleted = 0", [entry.sale_id])).length > 0) local.push(entry);
  }
  return local;
}

async function purgeLocally(saleId: string, storeId: string): Promise<Record<string, number>> {
  return atomically(async () => {
    const saleItems = await ids("SELECT id FROM sale_items WHERE sale_id = ? AND _deleted = 0", [saleId]);
    const rows: Record<string, string[]> = {
      sale_item_batches: saleItems.length ? await ids(`SELECT id FROM sale_item_batches WHERE sale_item_id IN (${placeholders(saleItems)}) AND _deleted = 0`, saleItems) : [],
      stock_movements: await ids("SELECT id FROM stock_movements WHERE reference_id = ? AND _deleted = 0", [saleId]),
      sale_services: await ids("SELECT id FROM sale_services WHERE sale_id = ? AND _deleted = 0", [saleId]),
      sale_items: saleItems,
      sales: [saleId],
    };
    const touchedBatches = rows.stock_movements.length
      ? await ids(`SELECT DISTINCT stock_batch_id AS id FROM stock_movements WHERE id IN (${placeholders(rows.stock_movements)}) AND stock_batch_id IS NOT NULL`, rows.stock_movements)
      : [];

    for (const [table, list] of Object.entries(rows)) {
      for (const id of list) await softDelete(table, id, { storeId, correlationId: saleId, skipAudit: true });
      if (list.length) await execute(`DELETE FROM _sync_queue WHERE table_name = ? AND record_id IN (${placeholders(list)})`, [table, ...list]);
    }
    if (touchedBatches.length) {
      const queued = await query<{ id: number; payload: string | null }>(
        `SELECT id, payload FROM _sync_queue WHERE table_name = 'stock_batches' AND operation = 'UPDATE' AND record_id IN (${placeholders(touchedBatches)})`,
        touchedBatches,
      );
      const quantityOnly = queued.filter((row) => isQuantityOnlyPayload(row.payload)).map((row) => row.id);
      if (quantityOnly.length) await execute(`DELETE FROM _sync_queue WHERE id IN (${quantityOnly.map(() => "?").join(", ")})`, quantityOnly);
    }

    const counts = Object.fromEntries(Object.entries(rows).map(([t, list]) => [t, list.length]));
    await logAction("ONLINE_ORDER_DUPLICATE_REPAIRED", "sales", saleId, { row_counts: counts }, storeId, saleId);
    return counts;
  });
}

// Online only, and the server decides what is a phantom (online-order design section 10, D-32).
export async function repairPhantomSale(saleId: string, storeId: string): Promise<PhantomRepairOutcome> {
  if (!navigator.onLine) return { ok: false, message: OFFLINE_MESSAGE };
  try {
    await apiClient.verifyDuplicateOnlineSale(saleId, storeId);
  } catch (error) {
    return { ok: false, message: refusalMessage(readApiFailure(error)) };
  }

  const rowCounts = await purgeLocally(saleId, storeId);
  await rewindPullWindow(storeId, "stock_batches", "online_order_duplicate_repair");
  pushRecordedSale();
  await apiClient.reportDuplicateOnlineSaleRepaired(saleId, rowCounts, storeId).catch(() => undefined);
  return { ok: true, rowCounts };
}
