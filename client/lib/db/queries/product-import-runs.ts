import { query, transaction, getActiveStoreId, insert, softDelete, logAction } from "@/lib/db/local-database";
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

export interface ImportRunSummary {
  runId: string;
  createdAt: string;
  userName: string;
  deviceLabel: string;
  fileName: string | null;
  created: number;
  updated: number;
  unchanged: number;
  batches: number;
  skipped: number;
  recounted: number;
  undone: boolean;
  hasFailedRecounts: boolean;
}

export interface UndoImportResult {
  batchesRemoved: number;
  productsRemoved: number;
  keptBatches: { batchId: string; reason: string }[];
  keptProducts: { productId: string; reason: string }[];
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

export async function listImportRuns(storeId?: string | null): Promise<ImportRunSummary[]> {
  const activeStore = storeId === undefined ? getActiveStoreId() : storeId;
  const rows = await query<{
    record_id: string;
    created_at: string;
    details: string | null;
    user_name: string | null;
  }>(
    `SELECT a.record_id, a.created_at, a.details,
            TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS user_name
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.user_id
     WHERE a.action = 'PRODUCT_IMPORT_RUN'
       ${activeStore ? "AND a.store_id = ?" : ""}
     ORDER BY a.created_at DESC
     LIMIT 50`,
    activeStore ? [activeStore] : [],
  );

  const undoneRows = await query<{ record_id: string }>(
    `SELECT record_id FROM audit_logs WHERE action = 'PRODUCT_IMPORT_UNDO'${activeStore ? " AND store_id = ?" : ""}`,
    activeStore ? [activeStore] : [],
  );
  const undoneSet = new Set(undoneRows.map((r) => r.record_id));

  const recountRows = await query<{ correlation_id: string; details: string | null }>(
    `SELECT correlation_id, details FROM audit_logs WHERE action = 'PRODUCT_IMPORT_RECOUNT'${activeStore ? " AND store_id = ?" : ""} ORDER BY created_at ASC`,
    activeStore ? [activeStore] : [],
  );
  const failedByRun = new Map<string, Set<string>>();
  for (const r of recountRows) {
    if (!r.details || !r.correlation_id) continue;
    try {
      const parsed = JSON.parse(r.details) as RecountOutcome;
      const set = failedByRun.get(r.correlation_id) ?? new Set<string>();
      if (parsed.status === "failed") set.add(parsed.productId);
      else set.delete(parsed.productId);
      failedByRun.set(r.correlation_id, set);
    } catch {
      continue;
    }
  }

  return rows.map((row) => {
    let parsed: Record<string, unknown> = {};
    try {
      if (row.details) parsed = JSON.parse(row.details) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
    return {
      runId: row.record_id,
      createdAt: row.created_at,
      userName: row.user_name?.trim() || "System",
      deviceLabel: typeof parsed.device_label === "string" && parsed.device_label ? parsed.device_label : "Unnamed device",
      fileName: typeof parsed.file_name === "string" ? parsed.file_name : null,
      created: Number(parsed.created ?? 0),
      updated: Number(parsed.updated ?? 0),
      unchanged: Number(parsed.unchanged ?? 0),
      batches: Number(parsed.batches ?? 0),
      skipped: Number(parsed.skipped ?? 0),
      recounted: Number(parsed.recounted ?? 0),
      undone: undoneSet.has(row.record_id),
      hasFailedRecounts: (failedByRun.get(row.record_id)?.size ?? 0) > 0,
    };
  });
}

export async function undoImportRun(
  runId: string,
  performedBy: string | null = null,
): Promise<UndoImportResult> {
  const existingUndo = await query<{ id: string }>(
    `SELECT id FROM audit_logs WHERE action = 'PRODUCT_IMPORT_UNDO' AND record_id = ? LIMIT 1`,
    [runId],
  );
  if (existingUndo.length > 0) {
    throw new Error("This import run has already been undone");
  }

  const undoCorrelationId = crypto.randomUUID();
  const keptBatches: { batchId: string; reason: string }[] = [];
  const keptProducts: { productId: string; reason: string }[] = [];
  let batchesRemoved = 0;
  let productsRemoved = 0;

  await transaction(async () => {
    const batchAudits = await query<{ record_id: string }>(
      `SELECT record_id FROM audit_logs
       WHERE correlation_id = ? AND action = 'INSERT' AND table_name = 'stock_batches'`,
      [runId],
    );

    for (const { record_id: batchId } of batchAudits) {
      const [batch] = await query<{ id: string; product_id: string; quantity: number; _deleted: number }>(
        `SELECT id, product_id, quantity, _deleted FROM stock_batches WHERE id = ? LIMIT 1`,
        [batchId],
      );
      if (!batch || batch._deleted === 1) continue;

      const movements = await query<{
        id: string;
        movement_type: string;
        quantity: number;
        reference_type: string | null;
        reference_id: string | null;
      }>(
        `SELECT id, movement_type, quantity, reference_type, reference_id
         FROM stock_movements
         WHERE stock_batch_id = ? AND _deleted = 0`,
        [batchId],
      );

      const onlyThisImport =
        movements.length === 1 &&
        movements[0].movement_type === "purchase" &&
        movements[0].reference_type === PRODUCT_IMPORT_REFERENCE_TYPE &&
        movements[0].reference_id === runId;

      if (!onlyThisImport) {
        keptBatches.push({ batchId, reason: "kept: stock already sold or moved" });
        continue;
      }

      const importQty = Number(movements[0].quantity ?? 0);
      if (importQty > 0) {
        await insert(
          "stock_movements",
          {
            product_id: batch.product_id,
            stock_batch_id: batchId,
            movement_type: "adjustment",
            quantity: -importQty,
            reference_type: "import_undo",
            reference_id: runId,
            reason: "Undo product import",
            performed_by: performedBy,
            movement_date: new Date().toISOString(),
          },
          { correlationId: undoCorrelationId },
        );
      }

      await softDelete("stock_batches", batchId, { correlationId: undoCorrelationId });
      batchesRemoved++;
    }

    const productAudits = await query<{ record_id: string }>(
      `SELECT record_id FROM audit_logs
       WHERE correlation_id = ? AND action = 'INSERT' AND table_name = 'products'`,
      [runId],
    );

    for (const { record_id: productId } of productAudits) {
      const [prod] = await query<{ id: string; _deleted: number }>(
        `SELECT id, _deleted FROM products WHERE id = ? LIMIT 1`,
        [productId],
      );
      if (!prod || prod._deleted === 1) continue;

      const [remainingBatch] = await query<{ id: string }>(
        `SELECT id FROM stock_batches WHERE product_id = ? AND _deleted = 0 LIMIT 1`,
        [productId],
      );
      if (remainingBatch) {
        keptProducts.push({ productId, reason: "kept: product still has stock batches" });
        continue;
      }

      const [saleRef] = await query<{ id: string }>(
        `SELECT id FROM sale_items WHERE product_id = ? AND _deleted = 0 LIMIT 1`,
        [productId],
      );
      const [poRef] = await query<{ id: string }>(
        `SELECT id FROM purchase_order_items WHERE product_id = ? AND _deleted = 0 LIMIT 1`,
        [productId],
      );
      if (saleRef || poRef) {
        keptProducts.push({ productId, reason: "kept: referenced by sales or purchase orders" });
        continue;
      }

      await softDelete("products", productId, { correlationId: undoCorrelationId });
      productsRemoved++;
    }

    await logAction(
      "PRODUCT_IMPORT_UNDO",
      "products",
      runId,
      {
        batches_removed: batchesRemoved,
        products_removed: productsRemoved,
        kept_batches: keptBatches.length,
        kept_products: keptProducts.length,
      },
      undefined,
      undoCorrelationId,
    );
  });

  return { batchesRemoved, productsRemoved, keptBatches, keptProducts };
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
      const stillFailed: RecountOutcome = { ...item, status: "failed", reason: err instanceof Error ? err.message : "Recount failed" };
      outcomes.push(stillFailed);
      await logAction("PRODUCT_IMPORT_RECOUNT", "products", item.productId, { ...stillFailed }, undefined, runId);
    }
  }
  return outcomes;
}
