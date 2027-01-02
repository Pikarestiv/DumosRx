import { query } from "@/lib/db/local-database";
import { getActiveStoreId } from "@/lib/db/core";
import { TRACKS_STOCK_SQL } from "@/lib/db/queries/track-stock-sql";
import { DEFAULT_EXPIRY_WARNING_DAYS } from "@/lib/utils/expiry-warning-days";
import { dispensableQuantitySql, expiredBatchSql, expiringBatchSql } from "@/lib/db/queries/stock-attention-sql";

export const RECENT_SALES_DAYS = 30;

export interface AttentionProduct {
  id: string;
  name: string;
}

export interface StockAttention {
  expired: { products: AttentionProduct[]; batchCount: number; value: number };
  expiring: { products: AttentionProduct[]; batchCount: number; nearestExpiry: string | null; nearestProduct: string | null };
  outOfStock: { products: AttentionProduct[] };
  lowStock: { products: AttentionProduct[]; unsoldCount: number };
  overStock: { products: AttentionProduct[] };
}

export interface StockAttentionIds {
  expired: ReadonlySet<string>;
  expiring: ReadonlySet<string>;
  outOfStock: ReadonlySet<string>;
  lowStock: ReadonlySet<string>;
  overStock: ReadonlySet<string>;
}

interface AttentionRow {
  id: string;
  name: string;
  expired_batches: number | null;
  expired_value: number | null;
  expiring_batches: number | null;
  nearest_expiry: string | null;
  on_hand: number | null;
  reorder_level: number | null;
  tracked: number;
  over_stock: number;
  sold: number;
}

export const recentlySoldSql = (scoped: boolean) =>
  `SELECT DISTINCT si.product_id FROM sales s JOIN sale_items si ON si.sale_id = s.id
   WHERE ${scoped ? "s.store_id = ? AND " : ""}s.created_at >= ? AND (s._deleted = 0 OR s._deleted IS NULL) AND COALESCE(si._deleted, 0) = 0`;

export async function getStockAttention(expiryDays: number = DEFAULT_EXPIRY_WARNING_DAYS): Promise<StockAttention> {
  const storeId = getActiveStoreId();
  const soldSince = new Date(Date.now() - RECENT_SALES_DAYS * 86_400_000).toISOString();
  const rows = await query<AttentionRow>(
    `WITH sold AS (${recentlySoldSql(!!storeId)}),
    sb AS (
      SELECT b.product_id,
        SUM(${dispensableQuantitySql("b")}) AS on_hand,
        SUM(CASE WHEN ${expiredBatchSql("b")} THEN 1 ELSE 0 END) AS expired_batches,
        SUM(CASE WHEN ${expiredBatchSql("b")} THEN b.quantity * COALESCE(b.cost_price, 0) ELSE 0 END) AS expired_value,
        SUM(CASE WHEN ${expiringBatchSql("b", expiryDays)} THEN 1 ELSE 0 END) AS expiring_batches,
        MIN(CASE WHEN ${expiringBatchSql("b", expiryDays)} THEN date(b.expiry_date) END) AS nearest_expiry
      FROM stock_batches b
      WHERE (b._deleted = 0 OR b._deleted IS NULL)${storeId ? " AND b.store_id = ?" : ""}
      GROUP BY b.product_id
    )
    SELECT * FROM (
      SELECT p.id, p.name, sb.expired_batches, sb.expired_value, sb.expiring_batches, sb.nearest_expiry,
        COALESCE(sb.on_hand, 0) AS on_hand, p.reorder_level,
        CASE WHEN ${TRACKS_STOCK_SQL("p")} AND p.reorder_level > 0 THEN 1 ELSE 0 END AS tracked,
        CASE WHEN ${TRACKS_STOCK_SQL("p")} AND p.max_stock_level IS NOT NULL AND COALESCE(sb.on_hand, 0) > p.max_stock_level THEN 1 ELSE 0 END AS over_stock,
        CASE WHEN sold.product_id IS NOT NULL THEN 1 ELSE 0 END AS sold
      FROM products p
      LEFT JOIN sb ON sb.product_id = p.id
      LEFT JOIN sold ON sold.product_id = p.id
      WHERE (p._deleted = 0 OR p._deleted IS NULL)${storeId ? " AND p.store_id = ?" : ""}
    )
    WHERE expired_batches > 0 OR expiring_batches > 0 OR (tracked = 1 AND on_hand <= reorder_level) OR over_stock = 1
    ORDER BY name COLLATE NOCASE`,
    storeId ? [storeId, soldSince, storeId, storeId] : [soldSince],
  );
  return buildStockAttention(rows);
}

function buildStockAttention(rows: AttentionRow[]): StockAttention {
  const result: StockAttention = {
    expired: { products: [], batchCount: 0, value: 0 },
    expiring: { products: [], batchCount: 0, nearestExpiry: null, nearestProduct: null },
    outOfStock: { products: [] },
    lowStock: { products: [], unsoldCount: 0 },
    overStock: { products: [] },
  };
  for (const row of rows) {
    const item = { id: row.id, name: row.name };
    const expired = Number(row.expired_batches) || 0;
    const expiring = Number(row.expiring_batches) || 0;
    if (expired > 0) {
      result.expired.products.push(item);
      result.expired.batchCount += expired;
      result.expired.value += Number(row.expired_value) || 0;
    }
    if (expiring > 0) {
      result.expiring.products.push(item);
      result.expiring.batchCount += expiring;
      if (row.nearest_expiry && (!result.expiring.nearestExpiry || row.nearest_expiry < result.expiring.nearestExpiry)) {
        result.expiring.nearestExpiry = row.nearest_expiry;
        result.expiring.nearestProduct = row.name;
      }
    }
    if (row.over_stock === 1) result.overStock.products.push(item);
    if (row.tracked !== 1) continue;
    const onHand = Number(row.on_hand) || 0;
    const low = onHand > 0 && onHand <= Number(row.reorder_level);
    if (row.sold !== 1) result.lowStock.unsoldCount += low ? 1 : 0;
    else if (onHand <= 0) result.outOfStock.products.push(item);
    else if (low) result.lowStock.products.push(item);
  }
  return result;
}

export function stockAttentionIds(attention?: StockAttention): StockAttentionIds {
  const ids = (list?: AttentionProduct[]) => new Set((list ?? []).map((p) => p.id));
  return {
    expired: ids(attention?.expired.products),
    expiring: ids(attention?.expiring.products),
    outOfStock: ids(attention?.outOfStock.products),
    lowStock: ids(attention?.lowStock.products),
    overStock: ids(attention?.overStock.products),
  };
}

export const attentionBadgeCount = (attention?: StockAttention) =>
  (attention?.expired.products.length ?? 0) + (attention?.outOfStock.products.length ?? 0);
