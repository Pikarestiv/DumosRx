import { query, softDelete, update } from "@/lib/db/local-database";
import { getActiveStoreId } from "@/lib/db/core";
import type { Product, ProductWithDetails, ProductWithStockRow, POSProduct } from "@/lib/types/product";
import type { AuditLogRow } from "@/lib/types/audit-log";
import type { StockMovementHistoryRow } from "@/lib/types/stock-movement";
import { HIDDEN_MOVEMENT_TYPES, HIDDEN_MOVEMENT_TYPES_SQL } from "@/lib/db/movement-types";
import { AUDIT_ACTIONS } from "@/lib/db/audit-actions";
import { missingExpiryBatchSql } from "@/lib/db/queries/stock-attention-sql";
import { sellableThroughSql } from "@/lib/utils/batch-expiry";

const lastBoughtPriceSql = (productIdRef: string) =>
  `(SELECT cost_price FROM stock_batches WHERE product_id = ${productIdRef} AND _deleted = 0 AND cost_price > 0 AND COALESCE(batch_number, '') NOT LIKE 'ADJ-%' ORDER BY created_at DESC LIMIT 1)`;

export async function getLastPurchaseCost(productId: string): Promise<number> {
  const rows = await query<{ cost: number | null }>(`SELECT ${lastBoughtPriceSql("?")} AS cost`, [productId]);
  return Number(rows[0]?.cost ?? 0);
}

export async function getProductsWithDetails() {
  const storeId = getActiveStoreId();
  return query<ProductWithDetails>(
    `SELECT m.*, c.name as category_name,
       (SELECT SUM(quantity) FROM stock_batches WHERE product_id = m.id AND _deleted = 0 AND is_active = 1) as stock_quantity,
       (SELECT SUM(cost_price * quantity) * 1.0 / NULLIF(SUM(quantity), 0) FROM stock_batches WHERE product_id = m.id AND _deleted = 0 AND is_active = 1 AND quantity > 0) as cost_price,
       (SELECT expiry_date FROM stock_batches WHERE product_id = m.id AND _deleted = 0 AND is_active = 1 AND quantity > 0 ORDER BY expiry_date ASC LIMIT 1) as expiry_date,
       (SELECT batch_number FROM stock_batches WHERE product_id = m.id AND _deleted = 0 AND is_active = 1 AND quantity > 0 ORDER BY expiry_date ASC LIMIT 1) as batch_number,
       (SELECT GROUP_CONCAT(DISTINCT location) FROM stock_batches WHERE product_id = m.id AND _deleted = 0 AND is_active = 1 AND location IS NOT NULL AND TRIM(location) != '') as batch_locations,
       (SELECT GROUP_CONCAT(DISTINCT batch_number) FROM stock_batches WHERE product_id = m.id AND _deleted = 0 AND is_active = 1 AND batch_number IS NOT NULL AND TRIM(batch_number) != '') as all_batch_numbers,
       (SELECT COUNT(*) FROM stock_batches WHERE product_id = m.id AND (_deleted = 0 OR _deleted IS NULL) AND ${missingExpiryBatchSql("stock_batches")}) as missing_expiry_batches,
       (SELECT COUNT(*) FROM stock_batches WHERE product_id = m.id AND _deleted = 0 AND is_active = 1 AND quantity > 0) as active_batch_count,
       (SELECT MAX(reconciled_at) FROM stock_audits WHERE product_id = m.id AND _deleted = 0 AND status = 'reconciled') as last_audited_at,
       ${lastBoughtPriceSql("m.id")} as last_bought_price
     FROM products m
     LEFT JOIN categories c ON m.category_id = c.id
     WHERE m._deleted = 0${storeId ? " AND m.store_id = ?" : ""}
     ORDER BY m.created_at DESC`,
    storeId ? [storeId] : [],
  );
}

export async function getCategoryByName(name: string) {
  const storeId = getActiveStoreId();
  const existing = await query<{ id: string }>(
    `SELECT id FROM categories WHERE name = ? COLLATE NOCASE AND _deleted = 0${storeId ? " AND (store_id = ? OR store_id IS NULL)" : ""}`,
    storeId ? [name, storeId] : [name],
  );
  if (existing && existing.length > 0) {
    return existing[0].id;
  }
  return null;
}

export async function getSupplierByName(name: string) {
  const storeId = getActiveStoreId();
  const existing = await query<{ id: string }>(
    `SELECT id FROM suppliers WHERE name = ? COLLATE NOCASE AND _deleted = 0${storeId ? " AND store_id = ?" : ""}`,
    storeId ? [name, storeId] : [name],
  );
  if (existing && existing.length > 0) {
    return existing[0].id;
  }
  return null;
}

export async function getSupplierNames() {
  const storeId = getActiveStoreId();
  const suppliers = await query<{ name: string }>(
    `SELECT name FROM suppliers WHERE _deleted = 0${storeId ? " AND store_id = ?" : ""}`,
    storeId ? [storeId] : [],
  );
  return suppliers.map((s) => s.name);
}

/** Lightweight product lookup for contexts (e.g. stock movement detail) that
 * only need the name/generic name/dosage form, not the full product record. */
export async function getProductBasicInfo(productId: string) {
  const rows = await query<{ name: string; generic_name?: string; dosage_form?: string }>(
    "SELECT name, generic_name, dosage_form FROM products WHERE id = ?",
    [productId],
  );
  return rows[0] || null;
}

// The weighted-average cost across a product's active batches - the same DISPLAY figure getProductsWithDetails() derives for the catalog.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-products-ts-L69
export async function getAverageCostPrice(productId: string): Promise<number | null> {
  const rows = await query<{ cost_price: number | null }>(
    `SELECT SUM(cost_price * quantity) * 1.0 / NULLIF(SUM(quantity), 0) as cost_price
     FROM stock_batches
     WHERE product_id = ? AND _deleted = 0 AND is_active = 1 AND quantity > 0`,
    [productId],
  );
  const value = rows[0]?.cost_price;
  return value == null ? null : Number(value);
}

export async function getProductByName(name: string) {
  const storeId = getActiveStoreId();
  const med = await query<{ id: string }>(
    `SELECT id FROM products WHERE name = ?${storeId ? " AND store_id = ?" : ""} LIMIT 1`,
    storeId ? [name, storeId] : [name],
  );
  return med && med.length > 0 ? med[0] : null;
}

export async function getProductList() {
  const storeId = getActiveStoreId();
  return query<Product>(
    `SELECT p.id, p.name, p.generic_name, p.category_id, c.name as category_name, p.manufacturer, p.strength, p.dosage_form, p.barcode, p.nafdac_number, p.variant_group
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id AND c._deleted = 0
     WHERE p._deleted = 0${storeId ? " AND p.store_id = ?" : ""}
     ORDER BY p.name ASC`,
    storeId ? [storeId] : [],
  );
}

export async function getProductsWithStock(): Promise<POSProduct[]> {
  const storeId = getActiveStoreId();
  const items = await query<ProductWithStockRow>(
    `SELECT p.*, c.name as category_name, COALESCE(SUM(sb.quantity), 0) as stock_quantity, GROUP_CONCAT(sb.batch_number, ', ') as batch_number, SUM(sb.cost_price * sb.quantity) * 1.0 / NULLIF(SUM(sb.quantity), 0) as avg_cost_price, ${lastBoughtPriceSql("p.id")} as last_bought_price
     FROM products p
     LEFT JOIN categories c ON p.category_id = c.id AND c._deleted = 0
     LEFT JOIN stock_batches sb ON p.id = sb.product_id AND sb._deleted = 0 AND sb.is_active = 1 AND ${sellableThroughSql("sb.expiry_date")}
     WHERE p._deleted = 0${storeId ? " AND p.store_id = ?" : ""}
     GROUP BY p.id
     ORDER BY p.name ASC`,
    storeId ? [storeId] : [],
  );

  return items.map((m) => {
    const tracksStock = m.track_stock !== 0;
    const defaultCostPrice =
      m.default_cost_price !== null && m.default_cost_price !== undefined
        ? Number(m.default_cost_price)
        : null;
    return {
      id: m.id,
      name: m.name,
      generic_name: m.generic_name || "",
      strength: m.strength || "",
      unit_price: m.selling_price || 0,
      stock: m.stock_quantity || 0,
      reorder_level: m.reorder_level || 10,
      cost_price: tracksStock
        ? (m.avg_cost_price || m.last_bought_price || 0)
        : defaultCostPrice,
      default_cost_price: defaultCostPrice,
      barcode: m.barcode || "",
      batch_number: m.batch_number || "",
      category_id: m.category_id || "",
      category_name: m.category_name || "",
      image_key: m.image_key ?? null,
      track_stock: tracksStock,
      unit_tracking: tracksStock && (m.unit_tracking === "imei" || m.unit_tracking === "serial") ? m.unit_tracking : null,
      is_available: m.is_available !== 0,
      variant_group: m.variant_group ?? null,
      is_addon: m.is_addon === 1,
    };
  });
}

export async function setProductAvailability(productId: string, available: boolean): Promise<void> {
  await update(
    "products",
    productId,
    { is_available: available ? 1 : 0 },
    { action: available ? AUDIT_ACTIONS.MARK_AVAILABLE : AUDIT_ACTIONS.MARK_UNAVAILABLE },
  );
}

export interface ProductCreator {
  created_at: string;
  user_name: string | null;
}

// Earliest audit_logs entry for this product, for the Details tab's "Created by / Date created" line; the fuller trail lives in the History ta…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-products-ts-L141
export async function getProductCreator(
  productId: string,
): Promise<ProductCreator | null> {
  const rows = await query<ProductCreator>(
    `SELECT al.created_at, TRIM(u.first_name || ' ' || u.last_name) as user_name
     FROM audit_logs al
     LEFT JOIN users u ON u.id = al.user_id
     WHERE al.table_name = 'products' AND al.record_id = ? AND UPPER(al.action) = 'INSERT'
     ORDER BY al.created_at ASC
     LIMIT 1`,
    [productId],
  );
  return rows[0] || null;
}

// @param viewerId - when provided, restricts results to entries performed by this user (pass undefined for viewers allowed to see everyone's a…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-queries-products-ts-L159
export async function getProductHistory(productId: string, viewerId?: string) {
  const auditLogs = await query<AuditLogRow>(
    `SELECT al.*, TRIM(u.first_name || ' ' || u.last_name) as user_name
     FROM audit_logs al
     LEFT JOIN users u ON u.id = al.user_id
     WHERE (al.record_id = ? OR (al.action IN ('${AUDIT_ACTIONS.BATCH_COST_CORRECTED}', '${AUDIT_ACTIONS.BATCH_DETAILS_CORRECTED}') AND al.table_name = 'stock_batches'
       AND al.record_id IN (SELECT id FROM stock_batches WHERE product_id = ?)))${viewerId ? " AND al.user_id = ?" : ""}
     ORDER BY al.created_at DESC`,
    viewerId ? [productId, productId, viewerId] : [productId, productId]
  );

  const stockMovements = await query<StockMovementHistoryRow>(
    `SELECT sm.*, TRIM(u.first_name || ' ' || u.last_name) as performed_by_name
     FROM stock_movements sm
     LEFT JOIN users u ON u.id = sm.performed_by
     WHERE sm.product_id = ? AND sm.movement_type NOT IN ${HIDDEN_MOVEMENT_TYPES_SQL}${viewerId ? " AND sm.performed_by = ?" : ""}
     ORDER BY sm.created_at DESC`,
    viewerId
      ? [productId, ...HIDDEN_MOVEMENT_TYPES, viewerId]
      : [productId, ...HIDDEN_MOVEMENT_TYPES]
  );

  return {
    auditLogs: auditLogs || [],
    stockMovements: stockMovements || [],
  };
}

export interface ProductDeletionBlockers {
  stockOnHand: number;
  openPurchaseOrders: number;
}

export async function getProductDeletionBlockers(
  productId: string,
): Promise<ProductDeletionBlockers> {
  const [stockRows, poRows] = await Promise.all([
    query<{ stock_on_hand: number | null }>(
      `SELECT COALESCE(SUM(ABS(quantity)), 0) as stock_on_hand
       FROM stock_batches
       WHERE product_id = ? AND _deleted = 0 AND is_active = 1`,
      [productId],
    ),
    query<{ open_orders: number | null }>(
      `SELECT COUNT(DISTINCT po.id) as open_orders
       FROM purchase_order_items poi
       JOIN purchase_orders po ON po.id = poi.po_id
       WHERE poi.product_id = ? AND poi._deleted = 0 AND po._deleted = 0
         AND po.status IN ('pending', 'sent', 'partially_received')`,
      [productId],
    ),
  ]);

  return {
    stockOnHand: Number(stockRows[0]?.stock_on_hand) || 0,
    openPurchaseOrders: Number(poRows[0]?.open_orders) || 0,
  };
}

export async function deleteProduct(id: string): Promise<void> {
  const { stockOnHand, openPurchaseOrders } = await getProductDeletionBlockers(id);

  if (stockOnHand > 0) {
    throw new Error(
      `This product still has ${stockOnHand} in stock. Clear or write off the stock before deleting it.`,
    );
  }
  if (openPurchaseOrders > 0) {
    throw new Error(
      `This product is on ${openPurchaseOrders} open purchase order${openPurchaseOrders === 1 ? "" : "s"}. Receive or cancel ${openPurchaseOrders === 1 ? "it" : "them"} before deleting it.`,
    );
  }

  await softDelete("products", id);
}
