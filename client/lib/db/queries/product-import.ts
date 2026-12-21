import { query, transaction, getActiveStoreId, insert, update, createSupplier, logAction } from "@/lib/db/local-database";
import { getCategoryByName, getSupplierByName } from "@/lib/db/queries/products";
import { getAllActiveBatchesForProduct } from "@/lib/db/queries/inventory";
import { PRODUCT_IMPORT_REFERENCE_TYPE } from "@/lib/constants/stock-adjustments";
import type { ProductImportRow } from "@/lib/utils/product-import-export";
import { roundMoney } from "@/lib/utils/pos-calculations";
import { normalise } from "@/lib/utils/duplicate-product";
import { computeNearKey } from "@/lib/product-import/product-identity";
import { buildImportPlan } from "@/lib/product-import/import-plan";
import { buildExactCopySignature } from "@/lib/product-import/import-plan-batches";
import {
  computeFileSha256,
  executeImportRecounts,
  findPreviousImportBySha256,
  retryImportRecounts,
  type PreviousImportRun,
} from "@/lib/db/queries/product-import-runs";
import type {
  ImportPlan,
  ImportRunResult,
  ProductIndexEntry,
} from "@/lib/product-import/types";

export { computeFileSha256, findPreviousImportBySha256, retryImportRecounts, type PreviousImportRun };

export interface DuplicateReport {
  batchNames: string[];
  exactCopyIndexes: number[];
}

export function classifyDuplicateRows(rows: ProductImportRow[]): DuplicateReport {
  const groups = new Map<string, number[]>();
  rows.forEach((row, index) => {
    const key = row.barcode?.trim()
      ? `barcode::${row.barcode.trim()}`
      : `name::${normalise(row.name)}::${normalise(row.category)}`;
    const list = groups.get(key) ?? [];
    list.push(index);
    groups.set(key, list);
  });

  const batchNames: string[] = [];
  const exactCopyIndexes: number[] = [];
  for (const indexes of groups.values()) {
    if (indexes.length < 2) continue;
    const seen = new Set<string>();
    for (const index of indexes) {
      const sig = buildExactCopySignature(rows[index]);
      if (seen.has(sig)) exactCopyIndexes.push(index);
      else seen.add(sig);
    }
    if (seen.size > 1) batchNames.push(rows[indexes[0]].name);
  }
  return { batchNames, exactCopyIndexes };
}

async function resolveCategoryId(name: string | undefined, correlationId: string): Promise<string | undefined> {
  const trimmed = name?.trim();
  if (!trimmed) return undefined;
  const existing = await getCategoryByName(trimmed);
  if (existing) return existing;
  return await insert("categories", { name: trimmed }, { correlationId });
}

async function resolveSupplierId(name: string | undefined): Promise<string | undefined> {
  const trimmed = name?.trim();
  if (!trimmed) return undefined;
  const existing = await getSupplierByName(trimmed);
  if (existing) return existing;
  return await createSupplier({ name: trimmed });
}

interface RawIndexRow {
  id: string;
  name: string;
  category_id: string | null;
  category_name: string | null;
  strength: string | null;
  barcode: string | null;
  selling_price: number | null;
  reorder_level: number | null;
  show_online: number | null;
  current_stock: number | null;
  active_batch_count: number | null;
  active_batch_cost: number | null;
}

export async function loadProductIndex(storeId?: string | null): Promise<ProductIndexEntry[]> {
  const activeStore = storeId === undefined ? getActiveStoreId() : storeId;
  const rows = await query<RawIndexRow>(
    `SELECT
       p.id,
       p.name,
       p.category_id,
       c.name AS category_name,
       p.strength,
       p.barcode,
       p.selling_price,
       p.reorder_level,
       p.show_online,
       COALESCE((SELECT SUM(sb.quantity) FROM stock_batches sb WHERE sb.product_id = p.id AND sb._deleted = 0 AND sb.is_active = 1), 0) AS current_stock,
       (SELECT COUNT(*) FROM stock_batches sb WHERE sb.product_id = p.id AND sb._deleted = 0 AND sb.is_active = 1) AS active_batch_count,
       (SELECT sb.cost_price FROM stock_batches sb WHERE sb.product_id = p.id AND sb._deleted = 0 AND sb.is_active = 1 LIMIT 1) AS active_batch_cost
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id AND c._deleted = 0
     WHERE p._deleted = 0${activeStore ? " AND p.store_id = ?" : ""}`,
    activeStore ? [activeStore] : [],
  );

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    nameKey: normalise(row.name),
    categoryId: row.category_id,
    categoryName: row.category_name,
    categoryKey: normalise(row.category_name) || null,
    strengthKey: normalise(row.strength) || null,
    barcode: row.barcode?.trim() || null,
    nearKey: computeNearKey(row.name),
    sellingPrice: row.selling_price ?? 0,
    reorderLevel: row.reorder_level ?? 10,
    showOnline: row.show_online ?? 1,
    strength: row.strength ?? null,
    currentStock: row.current_stock ?? 0,
    activeBatchCount: row.active_batch_count ?? 0,
    activeBatchCostPrice: row.active_batch_cost ?? null,
    source: "existing",
  }));
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: { row: number; reason: string }[];
  stockAdjusted: number;
  additionalBatches?: number;
}

export interface ApplyImportOptions {
  updateStockForMatched?: boolean;
  performedBy?: string | null;
  fileName?: string;
  fileSha256?: string;
  sheetName?: string;
  rowCount?: number;
  deviceLabel?: string;
  legacyResult?: boolean;
}

const YIELD_INTERVAL = 25;

export async function applyImportPlan(
  plan: ImportPlan,
  onProgress?: (completed: number, total: number) => void,
  options?: ApplyImportOptions,
): Promise<ImportRunResult> {
  if (options?.updateStockForMatched && !options.performedBy) {
    throw new Error("Importing stock for matched products requires a performing user");
  }

  const runId = crypto.randomUUID();
  const actionableLines = plan.lines.filter(
    (line) => line.included && line.action !== "conflict",
  );
  const result: ImportRunResult = {
    created: 0,
    updated: 0,
    skipped: plan.skipped
      .filter((s) => s.reason === "no_name")
      .map((s) => ({ row: s.sheetRow - 1, reason: "Missing product name" })),
    stockAdjusted: 0,
  };

  let unchanged = 0;
  let batchesCreated = 0;
  let additionalBatches = 0;
  const recountTargets: { productId: string; productName: string; quantity: number }[] = [];
  const total = actionableLines.length;

  await transaction(async () => {
    for (let i = 0; i < actionableLines.length; i++) {
      const line = actionableLines[i];
      try {
        if (line.action === "no_change") {
          unchanged++;
          continue;
        }

        if (line.action === "update" && line.matchedProductId) {
          const productUpdates: Record<string, unknown> = {};
          let costUpdate: number | undefined;

          for (const change of line.changes) {
            if (change.field === "category" && typeof change.to === "string") {
              const categoryId = await resolveCategoryId(change.to, runId);
              if (categoryId) productUpdates.category_id = categoryId;
            } else if (change.field === "cost_price" && typeof change.to === "number") {
              costUpdate = change.to;
            } else {
              productUpdates[change.field] = change.to;
            }
          }

          if (Object.keys(productUpdates).length > 0) {
            await update("products", line.matchedProductId, productUpdates, { correlationId: runId });
          }

          if (costUpdate !== undefined) {
            const activeBatches = await getAllActiveBatchesForProduct(line.matchedProductId);
            if (activeBatches.length === 1) {
              await update("stock_batches", activeBatches[0].id, { cost_price: costUpdate }, { correlationId: runId });
            }
          }

          if (options?.updateStockForMatched && line.recountTarget !== null) {
            recountTargets.push({
              productId: line.matchedProductId,
              productName: String(line.fields.name ?? line.matchedName ?? ""),
              quantity: line.recountTarget,
            });
          }

          result.updated++;
          continue;
        }

        if (line.action === "create") {
          const categoryName = typeof line.fields.category === "string" ? line.fields.category : undefined;
          const categoryId = await resolveCategoryId(categoryName, runId);
          const productId = await insert(
            "products",
            {
              name: String(line.fields.name ?? ""),
              category_id: categoryId ?? null,
              selling_price: Number(line.fields.selling_price ?? 0),
              reorder_level: Number(line.fields.reorder_level ?? 10),
              barcode: typeof line.fields.barcode === "string" ? line.fields.barcode : null,
              strength: typeof line.fields.strength === "string" ? line.fields.strength : null,
              show_online: Number(line.fields.show_online ?? 1),
            },
            { correlationId: runId },
          );

          for (const batch of line.batches) {
            const supplierId = await resolveSupplierId(batch.supplier ?? undefined);
            const batchId = await insert(
              "stock_batches",
              {
                product_id: productId,
                batch_number: batch.batchNumber,
                expiry_date: batch.expiryDate,
                quantity: batch.quantity,
                cost_price: batch.costPrice,
                supplier_id: supplierId ?? null,
                is_active: 1,
              },
              { correlationId: runId },
            );
            await insert(
              "stock_movements",
              {
                product_id: productId,
                stock_batch_id: batchId,
                movement_type: "purchase",
                quantity: batch.quantity,
                unit_cost: batch.costPrice,
                total_cost: batch.costPrice !== null ? roundMoney(batch.costPrice * batch.quantity) : null,
                reference_type: PRODUCT_IMPORT_REFERENCE_TYPE,
                reference_id: runId,
                reason: "Bulk import - opening stock",
                performed_by: options?.performedBy ?? null,
                movement_date: new Date().toISOString(),
              },
              { correlationId: runId, skipBatchSync: true },
            );
            batchesCreated++;
          }

          if (line.batches.length > 1) {
            additionalBatches += line.batches.length - 1;
          }
          result.created++;
        }
      } finally {
        onProgress?.(i + 1, total);
        if ((i + 1) % YIELD_INTERVAL === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
    }
  });

  const recount = await executeImportRecounts(recountTargets, runId, options?.performedBy ?? null);
  result.stockAdjusted = recount.adjusted;

  const hasWrites =
    result.created > 0 ||
    result.updated > 0 ||
    result.stockAdjusted > 0 ||
    recount.outcomes.length > 0;

  if (hasWrites) {
    await logAction(
      "PRODUCT_IMPORT_RUN",
      "products",
      runId,
      {
        file_name: options?.fileName ?? null,
        file_sha256: options?.fileSha256 ?? null,
        sheet_name: options?.sheetName ?? null,
        row_count: options?.rowCount ?? plan.lines.reduce((s, l) => s + l.sheetRows.length, 0) + plan.skipped.length,
        created: result.created,
        updated: result.updated,
        unchanged,
        batches: batchesCreated,
        skipped: plan.skipped.length,
        recounted: result.stockAdjusted,
        device_label: options?.deviceLabel ?? "Unnamed device",
      },
      undefined,
      runId,
    );
  }

  if (additionalBatches > 0) {
    result.additionalBatches = additionalBatches;
  }

  return {
    ...result,
    ...(recount.outcomes.length > 0 && !options?.legacyResult ? { recountOutcomes: recount.outcomes } : {}),
    ...(options?.fileName || options?.fileSha256 ? { runId, unchanged } : {}),
  };
}

export async function importProductRows(
  rows: ProductImportRow[],
  onProgress?: (completed: number, total: number) => void,
  options?: { updateStockForMatched?: boolean; performedBy?: string | null },
): Promise<ImportResult> {
  const index = await loadProductIndex();
  const plan = buildImportPlan(
    rows.map((row, i) => ({ sheetRow: i + 1, row })),
    index,
    { updateStockForMatched: options?.updateStockForMatched },
  );
  return applyImportPlan(plan, onProgress, { ...options, legacyResult: true });
}
