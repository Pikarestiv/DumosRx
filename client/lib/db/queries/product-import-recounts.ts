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
  const [runRow] = await query<{ created_at: string }>(
    `SELECT created_at FROM audit_logs
     WHERE record_id = ? AND action = 'PRODUCT_IMPORT_RUN'${activeStore ? " AND store_id = ?" : ""}
     LIMIT 1`,
    activeStore ? [runId, activeStore] : [runId],
  );

  const rows = await query<{ record_id: string; details: string | null; created_at: string }>(
    `SELECT record_id, details, created_at FROM audit_logs
     WHERE correlation_id = ? AND action = 'PRODUCT_IMPORT_RECOUNT'${activeStore ? " AND store_id = ?" : ""}
     ORDER BY created_at ASC, rowid ASC`,
    activeStore ? [runId, activeStore] : [runId],
  );

  const resolvedProducts = new Set<string>();
  const failedByProduct = new Map<string, RecountOutcome>();
  let earliestAttemptAt: string | null = runRow?.created_at ?? null;

  for (const row of rows) {
    if (!earliestAttemptAt || row.created_at < earliestAttemptAt) {
      earliestAttemptAt = row.created_at;
    }
    if (!row.details) continue;
    try {
      const parsed = JSON.parse(row.details) as RecountOutcome;
      if (parsed.status === "done" || parsed.status === "skipped") {
        resolvedProducts.add(parsed.productId);
      } else if (parsed.status === "failed") {
        failedByProduct.set(parsed.productId, parsed);
      }
    } catch {
      continue;
    }
  }

  const unresolved = [...failedByProduct.values()].filter(
    (o) => !resolvedProducts.has(o.productId),
  );
  const outcomes: RecountOutcome[] = [];

  const earliestMs = earliestAttemptAt ? Date.parse(earliestAttemptAt) : Number.NaN;

  for (const item of unresolved) {
    if (Number.isFinite(earliestMs)) {
      const movements = await query<{ id: string; created_at: string | null }>(
        `SELECT id, created_at FROM stock_movements
         WHERE product_id = ? AND _deleted = 0
           AND COALESCE(reference_id, '') != ?`,
        [item.productId, runId],
      );
      const hasNewerMovement = movements.some((m) => {
        if (!m.created_at) return false;
        const ms = Date.parse(m.created_at);
        return Number.isFinite(ms) && ms > earliestMs;
      });
      if (hasNewerMovement) {
        const skipped: RecountOutcome = {
          ...item,
          status: "skipped",
          reason: "skipped: stock changed after import",
        };
        outcomes.push(skipped);
        await logAction("PRODUCT_IMPORT_RECOUNT", "products", item.productId, { ...skipped }, undefined, runId);
        continue;
      }
    }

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
