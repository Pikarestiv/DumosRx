import { query } from "@/lib/db";
import { getActiveStoreId } from "@/lib/db/core";
import { TRACKS_STOCK_SQL } from "@/lib/db/queries/track-stock-sql";
import { ADJUSTMENT_REFERENCE_TYPE, AUDIT_REFERENCE_TYPE } from "@/lib/constants/stock-adjustments";
import { localDayLiteral, sellableThroughSql } from "@/lib/utils/batch-expiry";

export const NEAR_EXPIRY_WINDOW_DAYS = 90;

type Row = Record<string, unknown>;

const USER_NAME_SQL = (alias: string) =>
  `NULLIF(TRIM(COALESCE(${alias}.first_name, '') || ' ' || COALESCE(${alias}.last_name, '')), '')`;

function rangeWhere(column: string, from?: string, to?: string, storeColumn?: string) {
  let where = "";
  const params: string[] = [];
  if (from) { where += ` AND ${column} >= ?`; params.push(from); }
  if (to) { where += ` AND ${column} <= ?`; params.push(to); }
  const storeId = getActiveStoreId();
  if (storeId && storeColumn) { where += ` AND ${storeColumn} = ?`; params.push(storeId); }
  return { where, params };
}

export async function fetchNearExpiryReportData(): Promise<Row[]> {
  const storeId = getActiveStoreId();
  const rows = await query<Row & { "Days Left": number }>(
    `SELECT p.name as "Product", sb.batch_number as "Batch", date(sb.expiry_date) as "Expiry Date",
       CAST(julianday(date(sb.expiry_date)) - julianday(${localDayLiteral()}) AS INTEGER) as "Days Left",
       sb.quantity as "Qty", sb.quantity * sb.cost_price as "Cost Value"
     FROM stock_batches sb
     JOIN products p ON p.id = sb.product_id
     WHERE (sb._deleted = 0 OR sb._deleted IS NULL) AND (p._deleted = 0 OR p._deleted IS NULL)
       AND sb.quantity > 0 AND sb.expiry_date IS NOT NULL AND sb.expiry_date != ''
       AND date(sb.expiry_date) <= ${localDayLiteral(NEAR_EXPIRY_WINDOW_DAYS)}${storeId ? " AND sb.store_id = ?" : ""}
     ORDER BY date(sb.expiry_date) ASC, p.name ASC`,
    storeId ? [storeId] : [],
  );
  return rows.map((row) => {
    const days = row["Days Left"];
    const status = days < 0 ? "Expired" : days === 0 ? "Expires today" : `Expires in ${days} day${days === 1 ? "" : "s"}`;
    return { ...row, Status: status };
  });
}

export async function fetchLowStockReportData(): Promise<Row[]> {
  const storeId = getActiveStoreId();
  return query<Row>(
    `SELECT m.name as "Product", COALESCE(SUM(inv.quantity), 0) as "In Stock", COALESCE(m.reorder_level, 0) as "Reorder Level",
       MAX(0, COALESCE(m.reorder_level, 0) - COALESCE(SUM(inv.quantity), 0)) as "Short By", m.base_unit as "Unit",
       m.max_stock_level as "Max Stock", MAX(0, m.max_stock_level - COALESCE(SUM(inv.quantity), 0)) as "Suggested Order Qty",
       CASE WHEN COALESCE(SUM(inv.quantity), 0) <= 0 THEN 'Out of stock' ELSE 'Low' END as "Status"
     FROM products m
     LEFT JOIN stock_batches inv ON inv.product_id = m.id
       AND (inv._deleted = 0 OR inv._deleted IS NULL) AND (inv.is_active = 1 OR inv.is_active IS NULL)
       AND ${sellableThroughSql("inv.expiry_date")}${storeId ? " AND inv.store_id = ?" : ""}
     WHERE (m._deleted = 0 OR m._deleted IS NULL) AND ${TRACKS_STOCK_SQL("m")}${storeId ? " AND m.store_id = ?" : ""}
     GROUP BY m.id
     HAVING COALESCE(SUM(inv.quantity), 0) <= 0 OR (COALESCE(SUM(inv.quantity), 0) <= m.reorder_level AND m.reorder_level > 0)
     ORDER BY CASE WHEN COALESCE(SUM(inv.quantity), 0) <= 0 THEN 0 ELSE 1 END, "Short By" DESC, m.name ASC`,
    storeId ? [storeId, storeId] : [],
  );
}

export async function fetchStockAdjustmentsReportData(from?: string, to?: string): Promise<Row[]> {
  const range = rangeWhere("sm.created_at", from, to, "sm.store_id");
  return query<Row>(
    `SELECT sm.created_at as "Date", p.name as "Product", sm.quantity as "Change",
       sm.quantity * sm.unit_cost as "Value", sm.reason as "Reason",
       CASE sm.reference_type WHEN '${AUDIT_REFERENCE_TYPE}' THEN 'Stock count' ELSE 'Adjustment' END as "Source",
       COALESCE(${USER_NAME_SQL("u")}, 'Unknown') as "By"
     FROM stock_movements sm
     JOIN products p ON p.id = sm.product_id
     LEFT JOIN users u ON u.id = sm.performed_by
     WHERE (sm._deleted = 0 OR sm._deleted IS NULL)
       AND sm.reference_type IN ('${ADJUSTMENT_REFERENCE_TYPE}', '${AUDIT_REFERENCE_TYPE}')${range.where}
     ORDER BY sm.created_at DESC`,
    range.params,
  );
}

export async function fetchReturnsReportData(from?: string, to?: string): Promise<Row[]> {
  const range = rangeWhere("r.created_at", from, to, "r.store_id");
  return query<Row>(
    `SELECT r.created_at as "Date", s.transaction_number as "Sale #",
       (SELECT GROUP_CONCAT(COALESCE(si.product_name, p.name, 'Item') || ' ×' || ri.quantity, ', ')
          FROM return_items ri
          LEFT JOIN sale_items si ON si.id = ri.sale_item_id
          LEFT JOIN products p ON p.id = ri.product_id
         WHERE ri.return_id = r.id AND (ri._deleted = 0 OR ri._deleted IS NULL)) as "Items",
       r.total_refunded as "Refunded", r.reason as "Reason",
       COALESCE(${USER_NAME_SQL("u")}, 'Unknown') as "Processed By"
     FROM returns r
     LEFT JOIN sales s ON s.id = r.sale_id
     LEFT JOIN users u ON u.id = r.user_id
     WHERE (r._deleted = 0 OR r._deleted IS NULL)${range.where}
     ORDER BY r.created_at DESC`,
    range.params,
  );
}

export async function fetchVatReportData(from?: string, to?: string): Promise<Row[]> {
  const sales = rangeWhere("transaction_date", from, to, "store_id");
  const refunds = rangeWhere("r.created_at", from, to, "r.store_id");
  const [saleRows, refundRows] = await Promise.all([
    query<{ month: string; gross: number; vat: number }>(
      `SELECT strftime('%Y-%m', transaction_date, 'localtime') as month, SUM(total_amount) as gross, SUM(IFNULL(tax_amount, 0)) as vat
       FROM sales WHERE (_deleted = 0 OR _deleted IS NULL)${sales.where}
       GROUP BY month`,
      sales.params,
    ),
    query<{ month: string; vat: number }>(
      `SELECT strftime('%Y-%m', r.created_at, 'localtime') as month,
         SUM(CASE WHEN s.total_amount > 0 THEN r.total_refunded * IFNULL(s.tax_amount, 0) / s.total_amount ELSE 0 END) as vat
       FROM returns r JOIN sales s ON s.id = r.sale_id
       WHERE (r._deleted = 0 OR r._deleted IS NULL)${refunds.where}
       GROUP BY month`,
      refunds.params,
    ),
  ]);
  const months = Array.from(new Set([...saleRows.map((r) => r.month), ...refundRows.map((r) => r.month)])).sort();
  return months
    .map((month) => {
      const sale = saleRows.find((r) => r.month === month);
      const refundVat = refundRows.find((r) => r.month === month)?.vat ?? 0;
      const collected = sale?.vat ?? 0;
      return {
        Month: month,
        "Sales incl. VAT": sale?.gross ?? 0,
        "VAT Collected": collected,
        "VAT Refunded": refundVat,
        "Net VAT": collected - refundVat,
      };
    })
    .filter((row) => row["VAT Collected"] !== 0 || row["VAT Refunded"] !== 0);
}

export async function fetchPrescriptionsDispensedReportData(from?: string, to?: string): Promise<Row[]> {
  const range = rangeWhere("rx.dispensed_at", from, to, "rx.store_id");
  return query<Row>(
    `SELECT rx.dispensed_at as "Dispensed", rx.prescription_number as "Rx #", rx.patient_name as "Patient",
       rx.doctor_name as "Doctor",
       (SELECT GROUP_CONCAT(pi.product_name || ' ×' || IFNULL(pi.quantity, 0), ', ')
          FROM prescription_items pi
         WHERE pi.prescription_id = rx.id AND (pi._deleted = 0 OR pi._deleted IS NULL)) as "Items",
       COALESCE(${USER_NAME_SQL("u")}, 'Unknown') as "Entered By", rx.total_cost as "Total"
     FROM prescriptions rx
     LEFT JOIN users u ON u.id = rx.user_id
     WHERE (rx._deleted = 0 OR rx._deleted IS NULL) AND rx.status IN ('dispensed', 'completed')
       AND rx.dispensed_at IS NOT NULL${range.where}
     ORDER BY rx.dispensed_at DESC`,
    range.params,
  );
}
