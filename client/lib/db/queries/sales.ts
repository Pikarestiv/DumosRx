import { query } from "@/lib/db/local-database";
import { getActiveStoreId } from "@/lib/db/core";
import { PRICE_ADJUSTMENT_COLUMNS_SQL } from "@/lib/db/queries/price-adjustment-sql";
import { SALE_HAS_PRODUCT_LINES_SQL, SALE_HAS_SERVICE_LINES_SQL, SALE_LINE_NAMES_SQL, SALE_UNIT_COUNT_SQL } from "@/lib/db/queries/sale-line-summary-sql";
import { getSaleStockReconciliation } from "@/lib/db/queries/backorders";
import { getSaleServices } from "@/lib/db/queries/services";
import type { Sale, SaleWithDetails, SaleItemDetail, ReturnRecord, ReturnItemDetail, SaleServiceDetail } from "@/lib/types/sale";
import type { StockBatch } from "@/lib/types/stock-batch";
import type { StoreType } from "@/lib/constants/store-types";
import { withResolvedSaleLineNames, type SaleLineNameSource } from "@/lib/utils/sale-line-label";
import { groupParentAndChildLines } from "@/lib/utils/sale-lines-hierarchy";
import { attributeReturnedQuantities, type ReturnItemAttributionRow } from "@/lib/utils/returns-attribution";

export async function getSaleItems(saleId: string, storeType: StoreType) {
  // Products joined unfiltered on purpose, so a deleted product still names the
  // line: client/AGENTS.md, pinned by deleted-product-sales-history.test.ts.
  const rows = await query<SaleItemDetail & SaleLineNameSource>(
    `SELECT si.*, si.product_name AS snapshot_name, m.name AS live_name, m.strength AS live_strength FROM sale_items si JOIN products m ON si.product_id = m.id WHERE si.sale_id = ?`,
    [saleId]
  );
  await attachDeviceIdentifiers(rows, saleId);
  return groupParentAndChildLines(
    withResolvedSaleLineNames(rows, storeType),
    (row) => row.id,
    (row) => row.parent_line_id,
  );
}

export async function getTransactionDetails(saleId: string, storeType: StoreType) {
  try {
    const items = await query<SaleItemDetail & SaleLineNameSource & { created_at?: string }>(
      `SELECT
        si.*,
        si.product_name AS snapshot_name, m.name AS live_name, m.strength AS live_strength,
        si.cost_price as med_cost_price,
        0 as returned_quantity
       FROM sale_items si
       -- Unfiltered products join on purpose: a deleted product must still name
       -- its history (client/AGENTS.md; deleted-product-sales-history.test.ts).
       LEFT JOIN products m ON si.product_id = m.id
       WHERE si.sale_id = ? AND (si._deleted = 0 OR si._deleted IS NULL)
       ORDER BY si.created_at ASC, si.id ASC`,
      [saleId]
    );

    withResolvedSaleLineNames(items, storeType);
    await attachDeviceIdentifiers(items, saleId);
    const riCols = await query<{ name: string }>("PRAGMA table_info(return_items)");
    const hasSaleItemId = riCols.some((c) => c.name === "sale_item_id");
    const returnRows = await query<ReturnItemAttributionRow>(
      `SELECT ${hasSaleItemId ? "ri.sale_item_id" : "NULL as sale_item_id"}, ri.product_id, ri.quantity
       FROM return_items ri
       JOIN returns r ON ri.return_id = r.id
       WHERE r.sale_id = ?
         AND (ri._deleted = 0 OR ri._deleted IS NULL)
         AND (r._deleted = 0 OR r._deleted IS NULL)
       ORDER BY r.created_at ASC, ri.id ASC`,
      [saleId],
    );
    const attributed = attributeReturnedQuantities(items, returnRows);
    for (const item of items) {
      item.returned_quantity = attributed.get(item.id) ?? 0;
    }

    const returnsData = await query<{ total_refunded?: number }>(
      `SELECT SUM(total_refunded) as total_refunded FROM returns WHERE sale_id = ? AND (_deleted = 0 OR _deleted IS NULL)`,
      [saleId]
    );

    const stockReconciliation = await getSaleStockReconciliation(saleId);
    if (stockReconciliation.originallyOwed > 0 && stockReconciliation.byProduct) {
      for (const item of items) {
        const p = stockReconciliation.byProduct[item.product_id];
        if (p && p.originallyOwed > 0) {
          item.originally_owed = p.originallyOwed;
          item.settled_units = p.settled;
          item.outstanding_units = p.outstanding;
        }
      }
    }

    const services = await getSaleServices(saleId).catch(() => [] as SaleServiceDetail[]);
    const orderedItems = groupParentAndChildLines(items, (row) => row.id, (row) => row.parent_line_id);
    return { items: orderedItems, returnsData, stockReconciliation, services };
  } catch (error) {
    console.error("Failed to fetch transaction details:", error);
    
    // Fallback simple query just in case the complex one fails due to schema issues
    try {
      const fallbackItems = await query<SaleItemDetail & SaleLineNameSource>(
        `SELECT si.*, si.product_name AS snapshot_name, m.name AS live_name, m.strength AS live_strength, si.cost_price as med_cost_price, 0 as returned_quantity
         FROM sale_items si 
         LEFT JOIN products m ON si.product_id = m.id 
         WHERE si.sale_id = ? AND (si._deleted = 0 OR si._deleted IS NULL)`,
        [saleId]
      );
      return { items: withResolvedSaleLineNames(fallbackItems, storeType), returnsData: [], services: [] };
    } catch (innerError) {
      console.error("Fallback query also failed:", innerError);
      return { items: [], returnsData: [], services: [] };
    }
  }
}

export {
  type HeldTransaction,
  getHeldTransactions,
  getHeldTransactionCount,
} from "./held-transactions";

export async function getSaleItemBatches(saleItemId: string) {
  return query<{ id: string; stock_batch_id: string; quantity: number }>(
    "SELECT * FROM sale_item_batches WHERE sale_item_id = ? AND (_deleted = 0 OR _deleted IS NULL)",
    [saleItemId]
  );
}

export async function getStockBatchById(batchId: string) {
  const invs = await query<StockBatch>(
    "SELECT * FROM stock_batches WHERE id = ?",
    [batchId],
  );
  return invs[0] || null;
}

// --- EOD Summary Queries ---

export {
  getSalesTotalsByPaymentMethod,
  getTransactionCountByDate,
  getTopStaffByDate,
} from "./sales-eod";
import { attachDeviceIdentifiers } from "./sale-line-devices";


export async function getSaleById(saleId: string) {
  const rows = await query<SaleWithDetails>(
    `SELECT
      s.*,
      TRIM(c.first_name || ' ' || COALESCE(c.last_name, '')) as customer_name,
      ${SALE_UNIT_COUNT_SQL} as item_count
     FROM sales s
     LEFT JOIN customers c ON s.customer_id = c.id
     WHERE s.id = ? AND s._deleted = 0`,
    [saleId]
  );
  return rows[0] || null;
}

export async function getSaleByTransactionNumber(transactionNumber: string) {
  const storeId = getActiveStoreId();
  const rows = await query<SaleWithDetails>(
    `SELECT
      s.*,
      TRIM(c.first_name || ' ' || COALESCE(c.last_name, '')) as customer_name,
      ${SALE_UNIT_COUNT_SQL} as item_count
     FROM sales s
     LEFT JOIN customers c ON s.customer_id = c.id
     WHERE s.transaction_number = ? AND s._deleted = 0${storeId ? " AND s.store_id = ?" : ""}`,
    storeId ? [transactionNumber, storeId] : [transactionNumber]
  );
  return rows[0] || null;
}

/** Every reseller sale with a commission, newest first. */
export async function getResellerCommissionSales() {
  const storeId = getActiveStoreId();
  // item_names joins products unfiltered on purpose, so a deleted product still
  // shows: client/AGENTS.md, pinned by deleted-product-sales-history.test.ts.
  return query<SaleWithDetails>(
    `SELECT
      s.*,
      TRIM(c.first_name || ' ' || COALESCE(c.last_name, '')) as customer_name,
      ${SALE_LINE_NAMES_SQL} as item_names,
      COALESCE((SELECT ROUND(SUM(sm.quantity), 6) FROM stock_movements sm WHERE sm.reference_id = s.id AND sm.reference_type = 'backorder' AND (sm._deleted = 0 OR sm._deleted IS NULL)), 0) as stock_originally_owed,
      COALESCE((SELECT ROUND(SUM(ABS(sm.quantity)), 6) FROM stock_movements sm WHERE sm.reference_id = s.id AND sm.reference_type = 'backorder_settlement' AND (sm._deleted = 0 OR sm._deleted IS NULL)), 0) as stock_settled,
      ${PRICE_ADJUSTMENT_COLUMNS_SQL}
     FROM sales s
     LEFT JOIN customers c ON s.customer_id = c.id
     WHERE s.is_reseller_sale = 1 AND s._deleted = 0${storeId ? " AND s.store_id = ?" : ""}
     ORDER BY s.created_at DESC`,
    storeId ? [storeId] : [],
  );
}

export async function getPendingResellerCommissionTotal() {
  const storeId = getActiveStoreId();
  const rows = await query<{ total: number | null }>(
    `SELECT SUM(reseller_commission_amount) as total FROM sales
     WHERE is_reseller_sale = 1 AND reseller_commission_redeemed = 0 AND _deleted = 0${storeId ? " AND store_id = ?" : ""}`,
    storeId ? [storeId] : [],
  );
  return rows[0]?.total || 0;
}

/** Most recent (non-deleted) sale a prescription was dispensed through, if any. */
export async function getSaleForPrescription(prescriptionId: string) {
  const rows = await query<Sale>(
    `SELECT * FROM sales WHERE prescription_id = ? AND _deleted = 0 ORDER BY created_at DESC LIMIT 1`,
    [prescriptionId]
  );
  return rows[0] || null;
}

// With no dateRange, returns the 100 most recent sales (the default POS Recent Sales view).
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-sales-ts-L245
export async function getRecentSales(
  userId?: string,
  dateRange?: { from?: string; to?: string },
) {
  const storeId = getActiveStoreId();
  const userFilter = userId ? ` AND s.user_id = ?` : "";
  const storeFilter = storeId ? ` AND s.store_id = ?` : "";
  const params: string[] = [...(userId ? [userId] : [])];

  // `dateRange` carries plain yyyy-MM-dd calendar dates on the STORE's local wall clock (see use-my-today-sales.ts's getLocalTodayDate() and the…
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-db-queries-sales-ts-L256
  let dateFilter = "";
  if (dateRange?.from) {
    const [year, month, day] = dateRange.from.split("-").map(Number);
    dateFilter += " AND s.created_at >= ?";
    params.push(new Date(year, month - 1, day, 0, 0, 0, 0).toISOString());
  }
  if (dateRange?.to) {
    const [year, month, day] = dateRange.to.split("-").map(Number);
    dateFilter += " AND s.created_at <= ?";
    params.push(new Date(year, month - 1, day, 23, 59, 59, 999).toISOString());
  }
  if (storeId) params.push(storeId);

  // item_names joins products unfiltered on purpose, so a deleted product still
  // shows: client/AGENTS.md, pinned by deleted-product-sales-history.test.ts.
  return query<SaleWithDetails>(
    `SELECT
      s.*,
      TRIM(c.first_name || ' ' || COALESCE(c.last_name, '')) as customer_name,
      TRIM(u.first_name || ' ' || u.last_name) as cashier_name,
      ${SALE_UNIT_COUNT_SQL} as item_count,
      COALESCE((SELECT SUM(r.total_refunded) FROM returns r WHERE r.sale_id = s.id AND (r._deleted = 0 OR r._deleted IS NULL)), 0) as total_refunded,
      ${SALE_LINE_NAMES_SQL} as item_names,
      ${SALE_HAS_PRODUCT_LINES_SQL} as has_product_lines,
      ${SALE_HAS_SERVICE_LINES_SQL} as has_service_lines,
      COALESCE((SELECT ROUND(SUM(sm.quantity), 6) FROM stock_movements sm WHERE sm.reference_id = s.id AND sm.reference_type = 'backorder' AND (sm._deleted = 0 OR sm._deleted IS NULL)), 0) as stock_originally_owed,
      COALESCE((SELECT ROUND(SUM(ABS(sm.quantity)), 6) FROM stock_movements sm WHERE sm.reference_id = s.id AND sm.reference_type = 'backorder_settlement' AND (sm._deleted = 0 OR sm._deleted IS NULL)), 0) as stock_settled,
      ${PRICE_ADJUSTMENT_COLUMNS_SQL}
     FROM sales s
     LEFT JOIN customers c ON s.customer_id = c.id
     LEFT JOIN users u ON u.id = s.user_id
     WHERE s._deleted = 0${userFilter}${dateFilter}${storeFilter}
     ORDER BY s.created_at DESC
     LIMIT ${dateRange?.from || dateRange?.to ? 500 : 100}`,
    params,
  );
}

export async function getRecentlySoldProductIds() {
  const storeId = getActiveStoreId();
  // `SELECT DISTINCT product_id ...
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-db-queries-sales-ts-L300
  const data = await query<{ product_id: string }>(
    `SELECT product_id FROM (
       SELECT product_id, MAX(created_at) as last_sold_at
       FROM sale_items${storeId ? " WHERE store_id = ?" : ""}
       GROUP BY product_id
     )
     ORDER BY last_sold_at DESC LIMIT 5`,
    storeId ? [storeId] : [],
  );
  return data.map((d) => d.product_id);
}

export async function getCommonlySoldProductIds() {
  const storeId = getActiveStoreId();
  const data = await query<{ product_id: string; total_qty: number }>(
    `SELECT product_id, SUM(quantity) as total_qty FROM sale_items${storeId ? " WHERE store_id = ?" : ""} GROUP BY product_id ORDER BY total_qty DESC LIMIT 8`,
    storeId ? [storeId] : [],
  );
  return data.map((d) => d.product_id);
}

export async function getDailyCloseData(
  reportDate: string,
  storeType: StoreType,
  userId?: string,
  { until, withItems = true }: { until?: Date; withItems?: boolean } = {},
) {
  const [year, month, day] = reportDate.split('-').map(Number);
  const startIso = new Date(year, month - 1, day, 0, 0, 0, 0).toISOString();
  const dayEnd = new Date(year, month - 1, day, 23, 59, 59, 999);
  const endIso = (until && until < dayEnd ? until : dayEnd).toISOString();
  const storeId = getActiveStoreId();
  const own = userId ? " AND s.user_id = ?" : "";
  const p = (...base: string[]) => [...base, ...(storeId ? [storeId] : []), ...(userId ? [userId] : [])];

  const [salesToday, itemsToday, returnsToday, returnItemsToday] = await Promise.all([
    query<Sale & { item_names?: string }>(
      `SELECT s.*, ${PRICE_ADJUSTMENT_COLUMNS_SQL}, ${SALE_LINE_NAMES_SQL} as item_names FROM sales s WHERE s.transaction_date >= ? AND s.transaction_date <= ? AND s._deleted = 0${storeId ? " AND s.store_id = ?" : ""}${own}`,
      p(startIso, endIso),
    ),

    // Products joined unfiltered on purpose, so a deleted product still names the
    // line: client/AGENTS.md, pinned by deleted-product-sales-history.test.ts.
    !withItems ? Promise.resolve([]) : query<SaleItemDetail & SaleLineNameSource>(
      `SELECT si.*, si.product_name AS snapshot_name, m.name AS live_name, m.strength AS live_strength, si.cost_price as med_cost_price FROM sale_items si JOIN sales s ON si.sale_id = s.id LEFT JOIN products m ON si.product_id = m.id WHERE s.transaction_date >= ? AND s.transaction_date <= ? AND (si._deleted = 0 OR si._deleted IS NULL) AND (s._deleted = 0 OR s._deleted IS NULL)${storeId ? " AND s.store_id = ?" : ""}${own}`,
      p(startIso, endIso),
    ),

    query<ReturnRecord>(
      `SELECT r.*, s.payment_method, s.payment_details, s.change_given, s.transaction_number FROM returns r JOIN sales s ON r.sale_id = s.id WHERE r.created_at >= ? AND r.created_at <= ? AND (r._deleted = 0 OR r._deleted IS NULL)${storeId ? " AND r.store_id = ?" : ""}${own}`,
      p(startIso, endIso),
    ),

    // Uses the sale-time cost_price (pre-aggregated per (sale_id, product_id) to stay correct when a sale has >1 sale_items row for the same produ…
    // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-db-queries-sales-ts-L354
    !withItems ? Promise.resolve([]) : query<ReturnItemDetail & { med_cost_price?: number }>(
      `SELECT ri.*,
              CASE WHEN si_exact.id IS NOT NULL THEN si_exact.cost_price ELSE si.avg_cost_price END as exact_cost_price,
              IFNULL(CASE WHEN si_exact.id IS NOT NULL THEN si_exact.cost_price ELSE si.avg_cost_price END, 0) as med_cost_price
       FROM return_items ri
       JOIN returns r ON ri.return_id = r.id
       LEFT JOIN sales s ON s.id = r.sale_id
       LEFT JOIN products m ON ri.product_id = m.id
       LEFT JOIN sale_items si_exact ON si_exact.id = ri.sale_item_id AND (si_exact._deleted = 0 OR si_exact._deleted IS NULL)
       LEFT JOIN (SELECT sale_id, product_id, SUM(cost_price * quantity) * 1.0 / NULLIF(SUM(quantity), 0) as avg_cost_price FROM sale_items WHERE (_deleted = 0 OR _deleted IS NULL) GROUP BY sale_id, product_id) si
         ON si.sale_id = r.sale_id AND si.product_id = ri.product_id
       WHERE r.created_at >= ? AND r.created_at <= ? AND (ri._deleted = 0 OR ri._deleted IS NULL) AND (r._deleted = 0 OR r._deleted IS NULL)${storeId ? " AND ri.store_id = ?" : ""}${own}`,
      p(startIso, endIso),
    ),
  ]);

  return { salesToday, itemsToday: withResolvedSaleLineNames(itemsToday, storeType), returnsToday, returnItemsToday };
}
