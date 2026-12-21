import { query } from "@/lib/db/local-database";
import { getActiveStoreId } from "@/lib/db/core";
import { roundMoney } from "@/lib/utils/pos-calculations";

const WALK_IN_SUPPLIER_ID = "walk-in";
const WALK_IN_SUPPLIER_NAME = "Walk-in purchase";

export interface SupplierPriceQuote {
  supplierId: string;
  supplierName: string;
  baseUnitCost: number;
  recordedAt: string;
}

export interface ProductSupplierPriceInsight {
  productId: string;
  lastQuote: SupplierPriceQuote;
  comparisonQuote: SupplierPriceQuote | null;
  hasCheaperAlternative: boolean;
}

export interface BranchRebalanceSuggestion {
  productId: string;
  sourceStoreId: string;
  sourceStoreName: string;
  sourceProductId: string;
  availableQty: number;
  expiringIn60dQty: number;
  soldLast30d: number;
}

interface RawPurchaseQuoteRow {
  product_id: string;
  supplier_id: string;
  supplier_name: string;
  unit_cost: number;
  units_per_bulk: number | null;
  cost_price_override: number | null;
  recorded_at: string;
}

interface RawBatchQuoteRow {
  product_id: string;
  supplier_id: string;
  supplier_name: string;
  cost_price: number;
  recorded_at: string;
}

const SIBLING_ROWS_PER_VARIANT = 5;

function normalizePlaceholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

export async function getSupplierPriceInsightsForProducts(
  productIds: string[],
  excludePoId?: string | null,
): Promise<Map<string, ProductSupplierPriceInsight>> {
  const result = new Map<string, ProductSupplierPriceInsight>();
  const uniqueIds = Array.from(new Set(productIds.filter(Boolean)));
  if (uniqueIds.length === 0) return result;

  const storeId = getActiveStoreId();
  const inList = normalizePlaceholders(uniqueIds.length);

  const poParams: string[] = [...uniqueIds];
  if (excludePoId) poParams.push(excludePoId);
  if (storeId) poParams.push(storeId);

  const poRows = await query<RawPurchaseQuoteRow>(
    `SELECT
       poi.product_id,
       COALESCE(po.supplier_id, '${WALK_IN_SUPPLIER_ID}') AS supplier_id,
       COALESCE(s.name, '${WALK_IN_SUPPLIER_NAME}') AS supplier_name,
       poi.unit_cost,
       poi.units_per_bulk,
       poi.cost_price_override,
       COALESCE(po.received_at, po.order_date, po.created_at, poi.created_at, '') AS recorded_at
     FROM purchase_order_items poi
     JOIN purchase_orders po ON po.id = poi.po_id
     LEFT JOIN suppliers s ON s.id = po.supplier_id
     WHERE poi.product_id IN (${inList})
       AND (poi._deleted = 0 OR poi._deleted IS NULL)
       AND (po._deleted = 0 OR po._deleted IS NULL)
       AND (po.supplier_id IS NULL OR s.id IS NOT NULL)
       AND (s.id IS NULL OR s._deleted = 0 OR s._deleted IS NULL)
       AND (COALESCE(poi.quantity_received, 0) > 0 OR po.received_at IS NOT NULL OR COALESCE(po.status, 'pending') IN ('received', 'partial'))
       ${excludePoId ? "AND po.id != ?" : ""}
       ${storeId ? "AND po.store_id = ?" : ""}
     ORDER BY recorded_at DESC`,
    poParams,
  );

  const batchParams: string[] = [...uniqueIds];
  if (storeId) batchParams.push(storeId);

  const batchRows = await query<RawBatchQuoteRow>(
    `SELECT
       sb.product_id,
       COALESCE(sb.supplier_id, '${WALK_IN_SUPPLIER_ID}') AS supplier_id,
       COALESCE(s.name, '${WALK_IN_SUPPLIER_NAME}') AS supplier_name,
       sb.cost_price,
       COALESCE(sb.created_at, '') AS recorded_at
     FROM stock_batches sb
     LEFT JOIN suppliers s ON s.id = sb.supplier_id
     WHERE sb.product_id IN (${inList})
       AND (sb._deleted = 0 OR sb._deleted IS NULL)
       AND (sb.supplier_id IS NULL OR s.id IS NOT NULL)
       AND (s.id IS NULL OR s._deleted = 0 OR s._deleted IS NULL)
       AND sb.cost_price > 0
       AND COALESCE(sb.batch_number, '') NOT LIKE 'ADJ-%'
       AND NOT (
         COALESCE(sb.batch_number, '') = 'Opening Stock'
         OR (
           COALESCE(sb.batch_number, '') GLOB 'Opening Stock [0-9]*'
           AND COALESCE(sb.batch_number, '') NOT GLOB 'Opening Stock *[^0-9]*'
         )
       )
       AND NOT EXISTS (
         SELECT 1 FROM stock_movements m
         WHERE m.stock_batch_id = sb.id
           AND m.reference_type = 'import'
           AND m.movement_type = 'purchase'
           AND (m._deleted = 0 OR m._deleted IS NULL)
       )
       ${storeId ? "AND (sb.store_id = ? OR sb.store_id IS NULL)" : ""}
     ORDER BY recorded_at DESC`,
    batchParams,
  );

  const quotesByProduct = new Map<string, Map<string, SupplierPriceQuote>>();

  const recordQuote = (productId: string, quote: SupplierPriceQuote) => {
    if (!Number.isFinite(quote.baseUnitCost) || quote.baseUnitCost <= 0) return;
    let bySupplier = quotesByProduct.get(productId);
    if (!bySupplier) {
      bySupplier = new Map();
      quotesByProduct.set(productId, bySupplier);
    }
    const existing = bySupplier.get(quote.supplierId);
    if (!existing || quote.recordedAt > existing.recordedAt) {
      bySupplier.set(quote.supplierId, quote);
    }
  };

  for (const row of poRows) {
    const safeBulk = Math.max(1, Number(row.units_per_bulk) || 1);
    const resolvedCost =
      row.cost_price_override != null
        ? Number(row.cost_price_override)
        : Number(row.unit_cost) / safeBulk;
    recordQuote(row.product_id, {
      supplierId: row.supplier_id,
      supplierName: row.supplier_name,
      baseUnitCost: roundMoney(resolvedCost),
      recordedAt: row.recorded_at,
    });
  }

  for (const row of batchRows) {
    recordQuote(row.product_id, {
      supplierId: row.supplier_id,
      supplierName: row.supplier_name,
      baseUnitCost: roundMoney(Number(row.cost_price)),
      recordedAt: row.recorded_at,
    });
  }

  for (const [productId, supplierMap] of quotesByProduct.entries()) {
    const quotes = Array.from(supplierMap.values()).sort((a, b) =>
      b.recordedAt.localeCompare(a.recordedAt),
    );
    if (quotes.length === 0) continue;
    const lastQuote = quotes[0];
    const otherQuotes = quotes
      .slice(1)
      .sort((a, b) => a.baseUnitCost - b.baseUnitCost);
    const comparisonQuote = otherQuotes[0] ?? null;
    result.set(productId, {
      productId,
      lastQuote,
      comparisonQuote,
      hasCheaperAlternative: Boolean(
        comparisonQuote && comparisonQuote.baseUnitCost < lastQuote.baseUnitCost,
      ),
    });
  }

  return result;
}

export function formatSupplierPriceComparison(
  insight: ProductSupplierPriceInsight,
  formatCurrency: (amount: number) => string,
): string {
  const { lastQuote, comparisonQuote } = insight;
  const lastText = `Last bought at ${formatCurrency(lastQuote.baseUnitCost)} from ${lastQuote.supplierName}`;
  if (!comparisonQuote) return lastText;
  return `${lastText} (vs ${formatCurrency(comparisonQuote.baseUnitCost)} from ${comparisonQuote.supplierName})`;
}

interface RawLocalProductKey {
  id: string;
  name: string;
  strength: string | null;
  barcode: string | null;
}

interface RawSiblingStockRow {
  store_id: string;
  store_name: string;
  product_id: string;
  name: string;
  strength: string | null;
  barcode: string | null;
  reorder_level: number | null;
  available_qty: number;
  expiring_60d_qty: number;
  sold_30d: number;
}

export async function getSiblingBranchExcessForProducts(
  productIds: string[],
): Promise<Map<string, BranchRebalanceSuggestion>> {
  const result = new Map<string, BranchRebalanceSuggestion>();
  const activeStoreId = getActiveStoreId();
  const uniqueIds = Array.from(new Set(productIds.filter(Boolean)));
  if (!activeStoreId || uniqueIds.length === 0) return result;

  const siblingStores = await query<{ id: string }>(
    `SELECT id FROM stores WHERE id != ? AND (_deleted = 0 OR _deleted IS NULL) LIMIT 1`,
    [activeStoreId],
  );
  if (siblingStores.length === 0) return result;

  const inList = normalizePlaceholders(uniqueIds.length);
  const localProducts = await query<RawLocalProductKey>(
    `SELECT id, name, strength, barcode FROM products WHERE id IN (${inList})`,
    uniqueIds,
  );
  if (localProducts.length === 0) return result;

  const localNames = Array.from(new Set(localProducts.map((p) => p.name.trim().toLowerCase())));
  const localBarcodes = Array.from(
    new Set(localProducts.map((p) => p.barcode?.trim().toLowerCase() ?? "").filter(Boolean)),
  );
  const barcodeClause = localBarcodes.length
    ? ` OR LOWER(TRIM(p.barcode)) IN (${normalizePlaceholders(localBarcodes.length)})`
    : "";
  const nonAsciiNameClause = localNames.some((n) => /[^\x20-\x7e]/.test(n))
    ? " OR p.name GLOB '*[^ -~]*'"
    : "";

  const siblingRows = await query<RawSiblingStockRow>(
    `SELECT * FROM (
     SELECT grouped.*, ROW_NUMBER() OVER (
       PARTITION BY LOWER(TRIM(grouped.name)), LOWER(TRIM(COALESCE(grouped.strength, '')))
       ORDER BY grouped.expiring_60d_qty DESC, grouped.available_qty DESC
     ) AS variant_rank
     FROM (
     SELECT
       st.id AS store_id,
       st.name AS store_name,
       p.id AS product_id,
       p.name,
       p.strength,
       p.barcode,
       p.reorder_level,
       SUM(sb.quantity) AS available_qty,
       SUM(
         CASE
           WHEN sb.expiry_date IS NOT NULL
             AND sb.expiry_date != ''
             AND date(sb.expiry_date) <= date('now', '+60 days')
           THEN sb.quantity
           ELSE 0
         END
       ) AS expiring_60d_qty,
       COALESCE((
         SELECT SUM(si.quantity)
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         WHERE si.product_id = p.id
           AND (si._deleted = 0 OR si._deleted IS NULL)
           AND (s._deleted = 0 OR s._deleted IS NULL)
           AND COALESCE(s.payment_status, 'completed') != 'voided'
           AND date(COALESCE(s.transaction_date, s.created_at)) >= date('now', '-30 days')
       ), 0) AS sold_30d
     FROM products p
     JOIN stores st ON st.id = p.store_id AND (st._deleted = 0 OR st._deleted IS NULL)
     JOIN stock_batches sb ON sb.product_id = p.id
       AND sb.store_id = p.store_id
       AND (sb._deleted = 0 OR sb._deleted IS NULL)
       AND (sb.is_active = 1 OR sb.is_active IS NULL)
       AND sb.quantity > 0
       AND (sb.expiry_date IS NULL OR sb.expiry_date = '' OR date(sb.expiry_date) > date('now'))
     WHERE p.store_id != ?
       AND (p._deleted = 0 OR p._deleted IS NULL)
       AND (LOWER(TRIM(p.name)) IN (${normalizePlaceholders(localNames.length)})${barcodeClause}${nonAsciiNameClause})
     GROUP BY p.id
     HAVING SUM(sb.quantity) > 0
     ) grouped
     ) ranked
     WHERE variant_rank <= ?`,
    [activeStoreId, ...localNames, ...localBarcodes, SIBLING_ROWS_PER_VARIANT],
  );

  for (const local of localProducts) {
    const localBarcode = local.barcode?.trim().toLowerCase() || "";
    const localName = local.name.trim().toLowerCase();
    const localStrength = (local.strength ?? "").trim().toLowerCase();

    const candidates = siblingRows.filter((sib) => {
      const sibBarcode = sib.barcode?.trim().toLowerCase() || "";
      if (localBarcode && sibBarcode && localBarcode === sibBarcode) return true;
      return (
        sib.name.trim().toLowerCase() === localName &&
        (sib.strength ?? "").trim().toLowerCase() === localStrength
      );
    });

    let best: RawSiblingStockRow | null = null;
    for (const sib of candidates) {
      const avail = Number(sib.available_qty) || 0;
      const exp60 = Number(sib.expiring_60d_qty) || 0;
      const sold30 = Number(sib.sold_30d) || 0;
      const reorder = Math.max(5, Number(sib.reorder_level) || 10);
      const isSlowOrExcess = (sold30 === 0 && avail > reorder) || avail >= reorder * 2;
      if (exp60 <= 0 && !isSlowOrExcess) continue;

      if (!best || exp60 > Number(best.expiring_60d_qty) || avail > Number(best.available_qty)) {
        best = sib;
      }
    }

    if (best) {
      result.set(local.id, {
        productId: local.id,
        sourceStoreId: best.store_id,
        sourceStoreName: best.store_name,
        sourceProductId: best.product_id,
        availableQty: Number(best.available_qty) || 0,
        expiringIn60dQty: Number(best.expiring_60d_qty) || 0,
        soldLast30d: Number(best.sold_30d) || 0,
      });
    }
  }

  return result;
}
