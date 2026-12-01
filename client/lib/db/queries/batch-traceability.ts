import { query } from "@/lib/db/local-database";
import { getActiveStoreId } from "@/lib/db/core";

export interface TraceableBatchSummary {
  batchId: string;
  productId: string;
  productName: string;
  batchNumber: string;
  expiryDate: string | null;
  remainingQuantity: number;
  supplierName: string | null;
  location: string | null;
}

export interface BatchDispensingRecord {
  saleId: string;
  transactionNumber: string;
  transactionDate: string;
  quantityDispensed: number;
  quantityReturned: number;
  quantityHeld: number;
  unitPrice: number;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  customerEmail: string | null;
  isIdentified: boolean;
}

export interface BatchTraceabilityReport {
  batch: TraceableBatchSummary & {
    manufactureDate: string | null;
    baseUnit: string;
    isActive: boolean;
  };
  totalDispensedUnits: number;
  totalReturnedUnits: number;
  totalReceipts: number;
  identifiedCustomersCount: number;
  walkInReceiptsCount: number;
  records: BatchDispensingRecord[];
}

interface RawBatchSearchRow {
  batch_id: string;
  product_id: string;
  product_name: string;
  batch_number: string | null;
  expiry_date: string | null;
  quantity: number;
  supplier_name: string | null;
  location: string | null;
}

export async function searchTraceableBatches(
  rawQuery: string,
): Promise<TraceableBatchSummary[]> {
  const storeId = getActiveStoreId();
  const trimmed = rawQuery.trim();
  const like = `%${trimmed}%`;
  const params: string[] = [];

  let filterClause = "";
  if (trimmed.length > 0) {
    filterClause = "AND (COALESCE(sb.batch_number, '') LIKE ? OR p.name LIKE ?)";
    params.push(like, like);
  }
  if (storeId) params.push(storeId);

  const rows = await query<RawBatchSearchRow>(
    `SELECT
       sb.id AS batch_id,
       sb.product_id,
       p.name AS product_name,
       sb.batch_number,
       sb.expiry_date,
       sb.quantity,
       sup.name AS supplier_name,
       sb.location
     FROM stock_batches sb
     JOIN products p ON p.id = sb.product_id
     LEFT JOIN suppliers sup ON sup.id = sb.supplier_id AND (sup._deleted = 0 OR sup._deleted IS NULL)
     WHERE (sb._deleted = 0 OR sb._deleted IS NULL)
       AND (p._deleted = 0 OR p._deleted IS NULL)
       ${filterClause}
       ${storeId ? "AND p.store_id = ?" : ""}
     ORDER BY sb.created_at DESC
     LIMIT 25`,
    params,
  );

  return rows.map((row) => ({
    batchId: row.batch_id,
    productId: row.product_id,
    productName: row.product_name,
    batchNumber: row.batch_number || "Default",
    expiryDate: row.expiry_date ?? null,
    remainingQuantity: Number(row.quantity) || 0,
    supplierName: row.supplier_name ?? null,
    location: row.location ?? null,
  }));
}

interface RawBatchHeaderRow extends RawBatchSearchRow {
  manufacture_date: string | null;
  base_unit: string | null;
  is_active: number | null;
}

interface RawDispensingRow {
  sale_id: string;
  transaction_number: string;
  tx_date: string;
  dispensed_qty: number;
  sale_product_qty: number;
  returned_qty: number;
  unit_price: number;
  customer_id: string | null;
  first_name: string | null;
  last_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  rx_patient_name: string | null;
  rx_patient_phone: string | null;
}

export async function getBatchTraceabilityReport(
  batchId: string,
): Promise<BatchTraceabilityReport | null> {
  const storeId = getActiveStoreId();
  const headerParams: string[] = [batchId];
  if (storeId) headerParams.push(storeId);

  const headers = await query<RawBatchHeaderRow>(
    `SELECT
       sb.id AS batch_id,
       sb.product_id,
       p.name AS product_name,
       p.base_unit,
       sb.batch_number,
       sb.expiry_date,
       sb.manufacture_date,
       sb.quantity,
       sb.is_active,
       sb.location,
       sup.name AS supplier_name
     FROM stock_batches sb
     JOIN products p ON p.id = sb.product_id
     LEFT JOIN suppliers sup ON sup.id = sb.supplier_id AND (sup._deleted = 0 OR sup._deleted IS NULL)
     WHERE sb.id = ?
       AND (sb._deleted = 0 OR sb._deleted IS NULL)
       ${storeId ? "AND p.store_id = ?" : ""}
     LIMIT 1`,
    headerParams,
  );

  const header = headers[0];
  if (!header) return null;

  const saleParams: string[] = [batchId, batchId, header.product_id, header.product_id];
  if (storeId) saleParams.push(storeId);

  const rows = await query<RawDispensingRow>(
    `WITH batch_allocations AS (
       SELECT
         sib.sale_item_id,
         SUM(sib.quantity) AS qty
       FROM sale_item_batches sib
       WHERE sib.stock_batch_id = ?
         AND (sib._deleted = 0 OR sib._deleted IS NULL)
       GROUP BY sib.sale_item_id
       UNION ALL
       SELECT
         si_legacy.id AS sale_item_id,
         si_legacy.quantity AS qty
       FROM sale_items si_legacy
       WHERE si_legacy.stock_batch_id = ?
         AND (si_legacy._deleted = 0 OR si_legacy._deleted IS NULL)
         AND NOT EXISTS (
           SELECT 1 FROM sale_item_batches sib0
           WHERE sib0.sale_item_id = si_legacy.id
             AND (sib0._deleted = 0 OR sib0._deleted IS NULL)
         )
     )
     SELECT
       s.id AS sale_id,
       s.transaction_number,
       COALESCE(s.transaction_date, s.created_at) AS tx_date,
       SUM(ba.qty) AS dispensed_qty,
       COALESCE((
         SELECT SUM(si_all.quantity) FROM sale_items si_all
         WHERE si_all.sale_id = s.id AND si_all.product_id = ?
           AND (si_all._deleted = 0 OR si_all._deleted IS NULL)
       ), 0) AS sale_product_qty,
       COALESCE((
         SELECT SUM(ri.quantity) FROM return_items ri
         JOIN returns r ON r.id = ri.return_id
         WHERE r.sale_id = s.id AND ri.product_id = ?
           AND (ri._deleted = 0 OR ri._deleted IS NULL)
           AND (r._deleted = 0 OR r._deleted IS NULL)
       ), 0) AS returned_qty,
       MAX(si.unit_price) AS unit_price,
       s.customer_id,
       c.first_name,
       c.last_name,
       c.phone AS customer_phone,
       c.email AS customer_email,
       rx.patient_name AS rx_patient_name,
       rx.patient_phone AS rx_patient_phone
     FROM batch_allocations ba
     JOIN sale_items si ON si.id = ba.sale_item_id
       AND (si._deleted = 0 OR si._deleted IS NULL)
     JOIN sales s ON s.id = si.sale_id
       AND (s._deleted = 0 OR s._deleted IS NULL)
       AND COALESCE(s.payment_status, 'completed') != 'voided'
       ${storeId ? "AND s.store_id = ?" : ""}
     LEFT JOIN customers c ON c.id = s.customer_id AND (c._deleted = 0 OR c._deleted IS NULL)
     LEFT JOIN prescriptions rx ON rx.id = s.prescription_id AND (rx._deleted = 0 OR rx._deleted IS NULL)
     GROUP BY s.id
     ORDER BY COALESCE(s.transaction_date, s.created_at) DESC`,
    saleParams,
  );

  let totalDispensedUnits = 0;
  let totalReturnedUnits = 0;
  let walkInReceiptsCount = 0;
  const identifiedKeys = new Set<string>();

  const allRecords: BatchDispensingRecord[] = rows.map((row) => {
    const qty = Number(row.dispensed_qty) || 0;
    const fromOtherBatches = Math.max(0, (Number(row.sale_product_qty) || 0) - qty);
    const returned = Math.min(qty, Math.max(0, (Number(row.returned_qty) || 0) - fromOtherBatches));
    const held = qty - returned;
    totalDispensedUnits += qty;
    totalReturnedUnits += returned;

    const fullCustomerName = [row.first_name, row.last_name]
      .filter(Boolean)
      .join(" ")
      .trim();
    const resolvedName = fullCustomerName || row.rx_patient_name?.trim() || "";
    const resolvedPhone =
      row.customer_phone?.trim() || row.rx_patient_phone?.trim() || null;
    const isIdentified = Boolean(resolvedName || resolvedPhone);

    if (held > 0 && isIdentified) {
      identifiedKeys.add(
        row.customer_id || `${resolvedName.toLowerCase()}|${resolvedPhone ?? ""}`,
      );
    } else if (held > 0) {
      walkInReceiptsCount += 1;
    }

    return {
      saleId: row.sale_id,
      transactionNumber: row.transaction_number,
      transactionDate: row.tx_date || "",
      quantityDispensed: qty,
      quantityReturned: returned,
      quantityHeld: held,
      unitPrice: Number(row.unit_price) || 0,
      customerId: row.customer_id ?? null,
      customerName: resolvedName || "Walk-in Customer",
      customerPhone: resolvedPhone,
      customerEmail: row.customer_email?.trim() || null,
      isIdentified,
    };
  });

  return {
    batch: {
      batchId: header.batch_id,
      productId: header.product_id,
      productName: header.product_name,
      batchNumber: header.batch_number || "Default",
      expiryDate: header.expiry_date ?? null,
      manufactureDate: header.manufacture_date ?? null,
      remainingQuantity: Number(header.quantity) || 0,
      supplierName: header.supplier_name ?? null,
      location: header.location ?? null,
      baseUnit: header.base_unit || "Unit",
      isActive: header.is_active !== 0,
    },
    totalDispensedUnits,
    totalReturnedUnits,
    totalReceipts: allRecords.length,
    identifiedCustomersCount: identifiedKeys.size,
    walkInReceiptsCount,
    records: allRecords.slice(0, 50),
  };
}
