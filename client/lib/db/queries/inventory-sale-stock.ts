import { insert, query, transaction, isInTransaction } from "@/lib/db/local-database";
import type { StockBatch } from "@/lib/types/stock-batch";
import { roundMoney } from "@/lib/utils/pos-calculations";
import { BACKORDER_REASON, BACKORDER_REFERENCE_TYPE, OVERSELL_COMPENSATION_REASON, OVERSELL_REFERENCE_TYPE } from "@/lib/constants/stock-adjustments";
import { movementLogIsComplete } from "@/lib/db/sync-engine/stock-auto-heal";
import { getLastPurchaseCost } from "./products";
import {
  getBatchesForProduct,
  getAnyActiveBatchForProduct,
  getOrCreateTargetBatchForProduct,
} from "./inventory-batches";

interface RecordSaleItemStockParams {
  saleId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  /** Catalog price when the line was rung up; null when unknown. */
  listPrice?: number | null;
  costPrice: number | null;
  subtotal: number;
  cashierId: string | null;
  /** Ties this line item's audit_logs rows to the rest of the sale's, so
   * the Activity Log can collapse them into one entry. */
  correlationId?: string;
  /** The store sells past recorded stock: write the shortfall as an owed `backorder` row. */
  recordShortfallAsOwed?: boolean;
  /** Sourced on the spot externally: write sale_items and bypass shelf batch deduction. */
  isSpotSourced?: boolean;
  productName?: string | null;
  parentLineId?: string | null;
}

interface ShortfallCompensation {
  productId: string;
  batchId: string;
  units: number;
  referenceType: string;
  reason: string;
  saleId: string;
  unitCost: number;
  cashierId: string | null;
  correlationId?: string;
  movementDate: string;
}

async function writeShortfallCompensation(c: ShortfallCompensation) {
  await insert("stock_movements", {
    product_id: c.productId,
    stock_batch_id: c.batchId,
    movement_type: "adjustment",
    quantity: c.units,
    unit_cost: c.unitCost,
    total_cost: roundMoney(c.unitCost * c.units),
    reference_id: c.saleId,
    reference_type: c.referenceType,
    reason: c.reason,
    performed_by: c.cashierId,
    movement_date: c.movementDate,
  }, { correlationId: c.correlationId });
}

const heldUnitCost = (batch: StockBatch | undefined, fallbackCost: number) => {
  const cost = Number(batch?.cost_price ?? 0);
  return Number.isFinite(cost) && cost > 0 ? cost : fallbackCost;
};

export async function productTracksStock(productId: string): Promise<boolean> {
  const rows = await query<{ track_stock: number | null }>("SELECT track_stock FROM products WHERE id = ?", [productId]);
  return rows[0]?.track_stock !== 0;
}

// Inserts the sale_items row for one cart line and deducts/logs the stock it consumed.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-inventory-ts-L152
export async function recordSaleItemStock(params: RecordSaleItemStockParams) {
  // The quantity write and its `stock_movements` row must land together or a concurrent stock fold writes the pre-sale number back.
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-inventory-ts-L160
  if (isInTransaction()) return writeSaleItemStock(params);
  return transaction(() => writeSaleItemStock(params));
}

async function writeSaleItemStock({
  saleId,
  productId,
  quantity,
  unitPrice,
  listPrice,
  costPrice,
  subtotal,
  cashierId,
  correlationId,
  recordShortfallAsOwed,
  isSpotSourced = false,
  productName = null,
  parentLineId = null,
}: RecordSaleItemStockParams) {
  const untracked = !isSpotSourced && !(await productTracksStock(productId));
  if (isSpotSourced || untracked) {
    return insert("sale_items", {
      sale_id: saleId,
      product_id: productId,
      parent_line_id: parentLineId ?? null,
      product_name: productName,
      stock_batch_id: null,
      quantity,
      unit_price: unitPrice,
      list_price: listPrice ?? null,
      cost_price: untracked ? (costPrice != null ? costPrice : null) : costPrice ?? 0,
      total_price: subtotal,
    }, { correlationId });
  }
  // Prefer FEFO picking among batches that still show positive stock; if the product's true stock is already fully depleted, fall back to whatev…
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-db-queries-inventory-ts-L171
  const averageCost = costPrice ?? 0;
  const lastBoughtCost = await getLastPurchaseCost(productId);
  const fallbackCost = lastBoughtCost > 0 ? lastBoughtCost : averageCost;
  let batches = await getBatchesForProduct(productId);
  if (batches.length === 0) {
    batches = await getAnyActiveBatchForProduct(productId);
  }
  // Last resort, in order:
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-db-queries-inventory-ts-L179
  if (batches.length === 0) {
    batches = await getAnyActiveBatchForProduct(productId, { includeExpired: true });
  }
  if (batches.length === 0) {
    batches = [
      await getOrCreateTargetBatchForProduct(productId, {
        unitCost: fallbackCost,
        batchNumberPrefix: "SALE",
      }),
    ];
  }

  let remainingToDeduct = quantity;

  // Accumulates the total quantity deducted per unique batch id across BOTH the main positive-stock loop below and the partial-shortfall fallbac…
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-db-queries-inventory-ts-L210
  const deductionByBatchId = new Map<string, number>();

  // Batches touched by a deduction that exceeded what they actually had available (deduction > batch.quantity at the time it was applied) — i.e.
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-db-queries-inventory-ts-L223
  const oversoldBatchIds = new Set<string>();

  // What each touched batch has left as this call proceeds.
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-db-queries-inventory-ts-L231
  const liveQuantity = new Map<string, number>();
  const shortfallByBatchId = new Map<string, number>();

  // batch.quantity can be <= 0 when this batch only turned up via the getAnyActiveBatchForProduct fallback (nothing with positive stock left for…
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-db-queries-inventory-ts-L238
  const batchById = new Map<string, StockBatch>();
  const deductFromBatch = (batch: StockBatch) => {
    batchById.set(batch.id, batch);
    const available = liveQuantity.get(batch.id) ?? batch.quantity;
    const deduction =
      available > 0 ? Math.min(available, remainingToDeduct) : remainingToDeduct;

    if (deduction > available) {
      oversoldBatchIds.add(batch.id);
      const unheld = deduction - Math.max(0, available);
      shortfallByBatchId.set(
        batch.id,
        (shortfallByBatchId.get(batch.id) ?? 0) + unheld,
      );
    }

    liveQuantity.set(batch.id, Math.max(0, available - deduction));

    deductionByBatchId.set(
      batch.id,
      (deductionByBatchId.get(batch.id) ?? 0) + deduction,
    );

    remainingToDeduct -= deduction;
  };

  for (const batch of batches) {
    if (remainingToDeduct <= 0) break;
    await deductFromBatch(batch);
  }

  // Partial shortfall: the positive-stock batches above didn't cover the whole quantity — e.g.
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-db-queries-inventory-ts-L273
  if (remainingToDeduct > 0) {
    let fallbackBatches = await getAnyActiveBatchForProduct(productId);
    if (fallbackBatches.length === 0) {
      fallbackBatches = await getAnyActiveBatchForProduct(productId, { includeExpired: true });
    }
    for (const batch of fallbackBatches) {
      if (remainingToDeduct <= 0) break;
      await deductFromBatch(batch);
    }
  }

  const bookedAsOwed = Boolean(recordShortfallAsOwed) && shortfallByBatchId.size > 0;
  const consumedCost = (batchId: string, units: number) => {
    if (bookedAsOwed) return units * averageCost;
    const unheld = shortfallByBatchId.get(batchId) ?? 0;
    return (units - unheld) * heldUnitCost(batchById.get(batchId), fallbackCost) + unheld * fallbackCost;
  };
  let lineCost = 0;
  for (const [batchId, units] of deductionByBatchId) lineCost += consumedCost(batchId, units);

  const saleItemId = await insert("sale_items", {
    sale_id: saleId,
    product_id: productId,
    parent_line_id: parentLineId ?? null,
    product_name: productName,
    stock_batch_id: batches[0]?.id || null,
    quantity,
    unit_price: unitPrice,
    list_price: listPrice ?? null,
    cost_price: quantity > 0 ? roundMoney(lineCost / quantity) : averageCost,
    total_price: subtotal,
  }, { correlationId });

  const movementDate = new Date().toISOString();
  // A device behind on the log cannot tell an oversell from stock it has not pulled; the server backfill takes those.
  const compensate =
    !recordShortfallAsOwed && shortfallByBatchId.size > 0 && (await movementLogIsComplete());
  for (const [batchId, deduction] of deductionByBatchId) {
    await insert("sale_item_batches", {
      sale_item_id: saleItemId,
      stock_batch_id: batchId,
      quantity: deduction,
    }, { correlationId });

    await insert("stock_movements", {
      product_id: productId,
      stock_batch_id: batchId,
      movement_type: "sale",
      quantity: -Math.abs(deduction),
      unit_cost: roundMoney(consumedCost(batchId, deduction) / deduction),
      total_cost: roundMoney(consumedCost(batchId, deduction)),
      reference_id: saleId,
      reference_type: "sale",
      reason: oversoldBatchIds.has(batchId)
        ? "Customer sale (oversold — insufficient batch stock)"
        : "Customer sale",
      performed_by: cashierId,
      movement_date: movementDate,
    }, { correlationId });

    const shortfall = shortfallByBatchId.get(batchId) ?? 0;
    if (shortfall > 0) {
      if (recordShortfallAsOwed) {
        await writeShortfallCompensation({
          productId, batchId, units: shortfall, saleId, cashierId, correlationId,
          referenceType: BACKORDER_REFERENCE_TYPE, reason: BACKORDER_REASON, unitCost: costPrice || 0,
          movementDate,
        });
      } else if (compensate) {
        await writeShortfallCompensation({
          productId, batchId, units: shortfall, saleId, cashierId, correlationId,
          referenceType: OVERSELL_REFERENCE_TYPE, reason: OVERSELL_COMPENSATION_REASON, unitCost: costPrice || 0,
          movementDate,
        });
      }
    }
  }

  return saleItemId;
}
