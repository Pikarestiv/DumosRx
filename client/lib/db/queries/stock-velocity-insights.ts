import { query } from "@/lib/db/local-database";
import { getActiveStoreId } from "@/lib/db/core";
import { roundMoney } from "@/lib/utils/pos-calculations";

export type DeadStockWindowDays = 30 | 60 | 90;

export interface DeadStockItem {
  productId: string;
  productName: string;
  baseUnit: string;
  onHandQty: number;
  trappedCostValue: number;
  trappedRetailValue: number;
  lastSoldAt: string | null;
}

export interface DeadStockExposureReport {
  windowDays: DeadStockWindowDays;
  totalItems: number;
  totalUnits: number;
  trappedCostValue: number;
  trappedRetailValue: number;
  items: DeadStockItem[];
}

export interface ExpiryVelocityRiskItem {
  batchId: string;
  productId: string;
  productName: string;
  batchNumber: string;
  expiryDate: string;
  daysUntilExpiry: number;
  batchQuantity: number;
  soldLast30Days: number;
  dailyVelocity: number;
  projectedSoldUnits: number;
  atRiskUnits: number;
  atRiskCostValue: number;
  atRiskRetailValue: number;
  baseUnit: string;
}

export interface ExpiryVelocityRiskReport {
  totalBatches: number;
  totalAtRiskUnits: number;
  atRiskCostValue: number;
  atRiskRetailValue: number;
  items: ExpiryVelocityRiskItem[];
}

interface RawDeadStockRow {
  product_id: string;
  product_name: string;
  base_unit: string | null;
  on_hand_qty: number;
  trapped_cost: number;
  trapped_retail: number;
  last_sold_at: string | null;
}

export async function getDeadStockExposure(
  windowDays: DeadStockWindowDays = 30,
): Promise<DeadStockExposureReport> {
  const storeId = getActiveStoreId();
  const daysParam = String(windowDays);

  const params: string[] = [];
  if (storeId) params.push(storeId);
  params.push(daysParam, daysParam);
  if (storeId) params.push(storeId);
  params.push(daysParam);

  const rows = await query<RawDeadStockRow>(
    `SELECT
       p.id AS product_id,
       p.name AS product_name,
       p.base_unit,
       SUM(sb.quantity) AS on_hand_qty,
       SUM(sb.quantity * COALESCE(sb.cost_price, 0)) AS trapped_cost,
       SUM(sb.quantity) * COALESCE(p.selling_price, 0) AS trapped_retail,
       (
         SELECT MAX(COALESCE(s2.transaction_date, s2.created_at))
         FROM sale_items si2
         JOIN sales s2 ON s2.id = si2.sale_id
         WHERE si2.product_id = p.id
           AND (si2._deleted = 0 OR si2._deleted IS NULL)
           AND (s2._deleted = 0 OR s2._deleted IS NULL)
           AND COALESCE(s2.payment_status, 'completed') != 'voided'
       ) AS last_sold_at
     FROM products p
     JOIN stock_batches sb ON sb.product_id = p.id
       AND (sb._deleted = 0 OR sb._deleted IS NULL)
       AND (sb.is_active = 1 OR sb.is_active IS NULL)
       AND sb.quantity > 0
       AND (sb.expiry_date IS NULL OR sb.expiry_date = '' OR date(sb.expiry_date) >= date('now'))
       ${storeId ? "AND (sb.store_id = ? OR sb.store_id IS NULL)" : ""}
     LEFT JOIN (
       SELECT
         si.product_id,
         SUM(si.quantity) AS gross_sold
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       WHERE (si._deleted = 0 OR si._deleted IS NULL)
         AND (s._deleted = 0 OR s._deleted IS NULL)
         AND COALESCE(s.payment_status, 'completed') != 'voided'
         AND date(COALESCE(s.transaction_date, s.created_at)) >= date('now', '-' || ? || ' days')
       GROUP BY si.product_id
     ) recent_sales ON recent_sales.product_id = p.id
     LEFT JOIN (
       SELECT
         ri.product_id,
         SUM(ri.quantity) AS returned_qty
       FROM return_items ri
       JOIN returns r ON r.id = ri.return_id
       WHERE (ri._deleted = 0 OR ri._deleted IS NULL)
         AND (r._deleted = 0 OR r._deleted IS NULL)
         AND date(r.created_at) >= date('now', '-' || ? || ' days')
       GROUP BY ri.product_id
     ) recent_returns ON recent_returns.product_id = p.id
     WHERE (p._deleted = 0 OR p._deleted IS NULL)
       AND (p.is_active = 1 OR p.is_active IS NULL)
       ${storeId ? "AND p.store_id = ?" : ""}
     GROUP BY p.id
     HAVING MAX(COALESCE(recent_sales.gross_sold, 0) - COALESCE(recent_returns.returned_qty, 0), 0) = 0
       AND (
         COALESCE(MIN(NULLIF(sb.created_at, '')), NULLIF(p.created_at, '')) IS NULL
         OR date(COALESCE(MIN(NULLIF(sb.created_at, '')), NULLIF(p.created_at, ''))) <= date('now', '-' || ? || ' days')
       )
     ORDER BY trapped_cost DESC, on_hand_qty DESC`,
    params,
  );

  let totalUnits = 0;
  let trappedCostValue = 0;
  let trappedRetailValue = 0;

  const allItems: DeadStockItem[] = rows.map((row) => {
    const qty = Number(row.on_hand_qty) || 0;
    const cost = roundMoney(Number(row.trapped_cost) || 0);
    const retail = roundMoney(Number(row.trapped_retail) || 0);
    totalUnits += qty;
    trappedCostValue += cost;
    trappedRetailValue += retail;
    return {
      productId: row.product_id,
      productName: row.product_name,
      baseUnit: row.base_unit || "Unit",
      onHandQty: qty,
      trappedCostValue: cost,
      trappedRetailValue: retail,
      lastSoldAt: row.last_sold_at ?? null,
    };
  });

  return {
    windowDays,
    totalItems: allItems.length,
    totalUnits,
    trappedCostValue: roundMoney(trappedCostValue),
    trappedRetailValue: roundMoney(trappedRetailValue),
    items: allItems.slice(0, 50),
  };
}

interface RawExpiringBatchVelocityRow {
  batch_id: string;
  product_id: string;
  product_name: string;
  batch_number: string | null;
  expiry_date: string;
  days_until_expiry: number;
  quantity: number;
  unit_cost: number;
  selling_price: number;
  base_unit: string | null;
  sold_30d: number;
}

export async function getWillExpireBeforeSold(
  horizonDays = 180,
): Promise<ExpiryVelocityRiskReport> {
  const storeId = getActiveStoreId();
  const params: string[] = [String(horizonDays)];
  if (storeId) params.push(storeId);

  const rows = await query<RawExpiringBatchVelocityRow>(
    `WITH net_sales_30d AS (
       SELECT
         p_inner.id AS product_id,
         MAX(
           COALESCE((
             SELECT SUM(si.quantity)
             FROM sale_items si
             JOIN sales s ON s.id = si.sale_id
             WHERE si.product_id = p_inner.id
               AND (si._deleted = 0 OR si._deleted IS NULL)
               AND (s._deleted = 0 OR s._deleted IS NULL)
               AND COALESCE(s.payment_status, 'completed') != 'voided'
               AND date(COALESCE(s.transaction_date, s.created_at)) >= date('now', '-30 days')
           ), 0) -
           COALESCE((
             SELECT SUM(ri.quantity)
             FROM return_items ri
             JOIN returns r ON r.id = ri.return_id
             WHERE ri.product_id = p_inner.id
               AND (ri._deleted = 0 OR ri._deleted IS NULL)
               AND (r._deleted = 0 OR r._deleted IS NULL)
               AND date(r.created_at) >= date('now', '-30 days')
           ), 0),
           0
         ) AS sold_30d
       FROM products p_inner
       WHERE (p_inner._deleted = 0 OR p_inner._deleted IS NULL)
     )
     SELECT
       sb.id AS batch_id,
       sb.product_id,
       p.name AS product_name,
       sb.batch_number,
       sb.expiry_date,
       CAST(ROUND(julianday(date(sb.expiry_date)) - julianday(date('now'))) AS INTEGER) AS days_until_expiry,
       sb.quantity,
       COALESCE(sb.cost_price, 0) AS unit_cost,
       COALESCE(p.selling_price, 0) AS selling_price,
       p.base_unit,
       COALESCE(ns.sold_30d, 0) AS sold_30d
     FROM stock_batches sb
     JOIN products p ON p.id = sb.product_id
     LEFT JOIN net_sales_30d ns ON ns.product_id = p.id
     WHERE (sb._deleted = 0 OR sb._deleted IS NULL)
       AND (sb.is_active = 1 OR sb.is_active IS NULL)
       AND (p._deleted = 0 OR p._deleted IS NULL)
       AND sb.quantity > 0
       AND sb.expiry_date IS NOT NULL
       AND sb.expiry_date != ''
       AND date(sb.expiry_date) >= date('now')
       AND date(sb.expiry_date) <= date('now', '+' || ? || ' days')
       ${storeId ? "AND p.store_id = ?" : ""}
     ORDER BY sb.product_id ASC, date(sb.expiry_date) ASC, sb.created_at ASC`,
    params,
  );

  const priorUnitsByProduct = new Map<string, number>();
  const riskItems: ExpiryVelocityRiskItem[] = [];
  let totalAtRiskUnits = 0;
  let atRiskCostValue = 0;
  let atRiskRetailValue = 0;

  for (const row of rows) {
    const qty = Number(row.quantity) || 0;
    const daysLeft = Math.max(0, Number(row.days_until_expiry) || 0);
    const sold30d = Number(row.sold_30d) || 0;
    const dailyVelocity = sold30d / 30;
    const priorUnits = priorUnitsByProduct.get(row.product_id) ?? 0;

    const totalSellableBeforeExpiry = Math.floor(dailyVelocity * daysLeft);
    const projectedSoldUnits = Math.max(
      0,
      Math.min(qty, totalSellableBeforeExpiry - priorUnits),
    );
    const atRiskUnits = qty - projectedSoldUnits;
    priorUnitsByProduct.set(row.product_id, priorUnits + qty);

    if (atRiskUnits <= 0) continue;

    const batchRiskCost = roundMoney(atRiskUnits * (Number(row.unit_cost) || 0));
    const batchRiskRetail = roundMoney(atRiskUnits * (Number(row.selling_price) || 0));
    totalAtRiskUnits += atRiskUnits;
    atRiskCostValue += batchRiskCost;
    atRiskRetailValue += batchRiskRetail;

    riskItems.push({
      batchId: row.batch_id,
      productId: row.product_id,
      productName: row.product_name,
      batchNumber: row.batch_number || "No Lot",
      expiryDate: row.expiry_date,
      daysUntilExpiry: daysLeft,
      batchQuantity: qty,
      soldLast30Days: sold30d,
      dailyVelocity: Number(dailyVelocity.toFixed(2)),
      projectedSoldUnits,
      atRiskUnits,
      atRiskCostValue: batchRiskCost,
      atRiskRetailValue: batchRiskRetail,
      baseUnit: row.base_unit || "Unit",
    });
  }

  riskItems.sort(
    (a, b) =>
      b.atRiskCostValue - a.atRiskCostValue ||
      a.daysUntilExpiry - b.daysUntilExpiry,
  );

  return {
    totalBatches: riskItems.length,
    totalAtRiskUnits,
    atRiskCostValue: roundMoney(atRiskCostValue),
    atRiskRetailValue: roundMoney(atRiskRetailValue),
    items: riskItems.slice(0, 50),
  };
}
