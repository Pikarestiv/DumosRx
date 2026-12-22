import { query, getActiveStoreId, logAction } from "@/lib/db/local-database";
import { submitStockAudit } from "@/lib/db/queries/inventory";
import { PRODUCT_IMPORT_REFERENCE_TYPE } from "@/lib/constants/stock-adjustments";
import type { RecountOutcome } from "@/lib/product-import/types";

export async function executeImportRecounts(
  recountTargets: { productId: string; productName: string; quantity: number }[],
  runId: string,
  performedBy: string | null,
): Promise<{ adjusted: number; outcomes: RecountOutcome[] }> {
  const outcomes: RecountOutcome[] = [];
  let adjusted = 0;
  if (recountTargets.length === 0) return { adjusted, outcomes };

  const ids = recountTargets.map((u) => u.productId);
  const systemQuantities = await query<{ id: string; qty: number | null }>(
    `SELECT p.id, (SELECT SUM(sb.quantity) FROM stock_batches sb WHERE sb.product_id = p.id AND sb._deleted = 0 AND sb.is_active = 1) as qty
     FROM products p WHERE p.id IN (${ids.map(() => "?").join(",")})`,
    ids,
  );
  const systemQtyById = new Map(systemQuantities.map((r) => [r.id, r.qty ?? 0]));
  const changed = recountTargets.filter(
    (u) => (systemQtyById.get(u.productId) ?? 0) !== u.quantity,
  );

  for (const target of changed) {
    try {
      await submitStockAudit(
        [{ productId: target.productId, systemQty: systemQtyById.get(target.productId) ?? 0, countedQty: target.quantity, reason: "Bulk import stock update" }],
        performedBy,
        PRODUCT_IMPORT_REFERENCE_TYPE,
        runId,
      );
      adjusted++;
      outcomes.push({ productId: target.productId, productName: target.productName, targetQty: target.quantity, status: "done" });
    } catch (err) {
      outcomes.push({
        productId: target.productId,
        productName: target.productName,
        targetQty: target.quantity,
        status: "failed",
        reason: err instanceof Error ? err.message : "Recount failed",
      });
    }
  }

  for (const outcome of outcomes) {
    await logAction("PRODUCT_IMPORT_RECOUNT", "products", outcome.productId, { ...outcome }, undefined, runId);
  }
  return { adjusted, outcomes };
}

export async function retryImportRecounts(
  runId: string,
  performedBy: string | null,
  storeId?: string | null,
): Promise<RecountOutcome[]> {
  const activeStore = storeId === undefined ? getActiveStoreId() : storeId;
  const rows = await query<{ record_id: string; details: string | null }>(
    `SELECT record_id, details FROM audit_logs
     WHERE correlation_id = ? AND action = 'PRODUCT_IMPORT_RECOUNT'${activeStore ? " AND store_id = ?" : ""}
     ORDER BY created_at ASC, rowid ASC`,
    activeStore ? [runId, activeStore] : [runId],
  );
  const latestByProduct = new Map<string, RecountOutcome>();
  for (const row of rows) {
    if (!row.details) continue;
    try {
      const parsed = JSON.parse(row.details) as RecountOutcome;
      latestByProduct.set(parsed.productId, parsed);
    } catch {
      continue;
    }
  }

  const failed = [...latestByProduct.values()].filter((o) => o.status === "failed");
  const outcomes: RecountOutcome[] = [];
  for (const item of failed) {
    try {
      await submitStockAudit(
        [{ productId: item.productId, systemQty: 0, countedQty: item.targetQty, reason: "Bulk import stock update (retry)" }],
        performedBy,
        PRODUCT_IMPORT_REFERENCE_TYPE,
        runId,
      );
      const done: RecountOutcome = { ...item, status: "done", reason: undefined };
      outcomes.push(done);
      await logAction("PRODUCT_IMPORT_RECOUNT", "products", item.productId, { ...done }, undefined, runId);
    } catch (err) {
      const stillFailed: RecountOutcome = { ...item, status: "failed", reason: err instanceof Error ? err.message : "Recount failed" };
      outcomes.push(stillFailed);
      await logAction("PRODUCT_IMPORT_RECOUNT", "products", item.productId, { ...stillFailed }, undefined, runId);
    }
  }
  return outcomes;
}
