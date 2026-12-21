import { query, getActiveStoreId, logAction } from "@/lib/db/local-database";
import { submitStockAudit } from "@/lib/db/queries/inventory";
import { PRODUCT_IMPORT_REFERENCE_TYPE } from "@/lib/constants/stock-adjustments";
import type { RecountOutcome } from "@/lib/product-import/types";

export async function computeFileSha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface PreviousImportRun {
  runId: string;
  createdAt: string;
  deviceLabel: string;
  fileName: string | null;
}

export async function findPreviousImportBySha256(
  sha256: string,
  storeId?: string | null,
): Promise<PreviousImportRun | null> {
  const activeStore = storeId === undefined ? getActiveStoreId() : storeId;
  const rows = await query<{ record_id: string; created_at: string; details: string | null }>(
    `SELECT record_id, created_at, details
     FROM audit_logs
     WHERE action = 'PRODUCT_IMPORT_RUN'
       ${activeStore ? "AND store_id = ?" : ""}
     ORDER BY created_at DESC
     LIMIT 100`,
    activeStore ? [activeStore] : [],
  );
  for (const row of rows) {
    if (!row.details) continue;
    try {
      const parsed = JSON.parse(row.details) as Record<string, unknown>;
      if (parsed.file_sha256 === sha256) {
        return {
          runId: row.record_id,
          createdAt: row.created_at,
          deviceLabel: typeof parsed.device_label === "string" && parsed.device_label ? parsed.device_label : "Unnamed device",
          fileName: typeof parsed.file_name === "string" ? parsed.file_name : null,
        };
      }
    } catch {
      continue;
    }
  }
  return null;
}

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
        [
          {
            productId: target.productId,
            systemQty: systemQtyById.get(target.productId) ?? 0,
            countedQty: target.quantity,
            reason: "Bulk import stock update",
          },
        ],
        performedBy,
        PRODUCT_IMPORT_REFERENCE_TYPE,
        runId,
      );
      adjusted++;
      outcomes.push({
        productId: target.productId,
        productName: target.productName,
        targetQty: target.quantity,
        status: "done",
      });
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
): Promise<RecountOutcome[]> {
  const rows = await query<{ record_id: string; details: string | null }>(
    `SELECT record_id, details FROM audit_logs WHERE correlation_id = ? AND action = 'PRODUCT_IMPORT_RECOUNT' ORDER BY created_at ASC`,
    [runId],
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
      const reason = err instanceof Error ? err.message : "Recount failed";
      const stillFailed: RecountOutcome = { ...item, status: "failed", reason };
      outcomes.push(stillFailed);
      await logAction("PRODUCT_IMPORT_RECOUNT", "products", item.productId, { ...stillFailed }, undefined, runId);
    }
  }

  return outcomes;
}
