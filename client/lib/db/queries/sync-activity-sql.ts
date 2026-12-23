import { CRASH_REPORT_QUEUE_ROW_SQL } from "@/lib/db/crash-report-sync";

const QUEUED_SALE = (saleIdSql: string) =>
  `EXISTS (SELECT 1 FROM _sync_queue ps WHERE ps.table_name = 'sales' AND ps.record_id = ${saleIdSql})`;

const SALE_TOUCHED_BATCHES_SQL = `SELECT m.stock_batch_id
    FROM _sync_queue qm
    JOIN stock_movements m ON m.id = qm.record_id
   WHERE qm.table_name = 'stock_movements' AND m.reference_type = 'sale'
     AND ${QUEUED_SALE("m.reference_id")}`;

/** One row per thing a person did: telemetry and the records a queued sale
 *  wrote alongside itself are counted with that sale, not on their own. */
export const VISIBLE_CHANGE_SQL = `(
  NOT ${CRASH_REPORT_QUEUE_ROW_SQL}
  AND q.table_name <> 'audit_logs'
  AND NOT (q.table_name = 'sale_items'
    AND ${QUEUED_SALE("(SELECT c.sale_id FROM sale_items c WHERE c.id = q.record_id)")})
  AND NOT (q.table_name = 'sale_services'
    AND ${QUEUED_SALE("(SELECT c.sale_id FROM sale_services c WHERE c.id = q.record_id)")})
  AND NOT (q.table_name = 'sale_item_batches'
    AND ${QUEUED_SALE(`(SELECT si.sale_id FROM sale_item_batches b JOIN sale_items si ON si.id = b.sale_item_id WHERE b.id = q.record_id)`)})
  AND NOT (q.table_name = 'stock_movements'
    AND ${QUEUED_SALE(`(SELECT m.reference_id FROM stock_movements m WHERE m.id = q.record_id AND m.reference_type = 'sale')`)})
  AND NOT (q.table_name = 'stock_batches' AND q.operation = 'UPDATE'
    AND q.record_id IN (${SALE_TOUCHED_BATCHES_SQL}))
)`;

/** Label columns for a (table_name, record_id) pair named `t`. */
export const RECORD_DETAIL_SQL = (t: string) => `
  CASE ${t}.table_name
    WHEN 'products' THEN (SELECT name FROM products WHERE id = ${t}.record_id)
    WHEN 'stock_batches' THEN (
      SELECT TRIM(COALESCE(p.name, '') || CASE WHEN sb.batch_number IS NOT NULL AND sb.batch_number <> '' THEN ' · ' || sb.batch_number ELSE '' END)
        FROM stock_batches sb LEFT JOIN products p ON p.id = sb.product_id WHERE sb.id = ${t}.record_id)
    WHEN 'stock_movements' THEN (
      SELECT p.name FROM stock_movements sm JOIN products p ON p.id = sm.product_id WHERE sm.id = ${t}.record_id)
    WHEN 'sales' THEN (SELECT transaction_number FROM sales WHERE id = ${t}.record_id)
    WHEN 'customers' THEN (
      SELECT TRIM(first_name || ' ' || COALESCE(last_name, '')) FROM customers WHERE id = ${t}.record_id)
    WHEN 'suppliers' THEN (SELECT name FROM suppliers WHERE id = ${t}.record_id)
    WHEN 'categories' THEN (SELECT name FROM categories WHERE id = ${t}.record_id)
  END AS record_name,
  CASE ${t}.table_name WHEN 'sales' THEN (SELECT total_amount FROM sales WHERE id = ${t}.record_id) END AS amount,
  CASE ${t}.table_name WHEN 'sales' THEN (SELECT COUNT(*) FROM sale_items WHERE sale_id = ${t}.record_id) END AS item_count,
  CASE ${t}.table_name WHEN 'stock_movements' THEN (SELECT quantity FROM stock_movements WHERE id = ${t}.record_id) END AS quantity,
  CASE ${t}.table_name WHEN 'stock_movements' THEN (SELECT movement_type FROM stock_movements WHERE id = ${t}.record_id) END AS movement_type,
  CASE ${t}.table_name
    WHEN 'sales' THEN (SELECT COALESCE(u.first_name, u.username) FROM sales s JOIN users u ON u.id = s.user_id WHERE s.id = ${t}.record_id)
    WHEN 'stock_movements' THEN (SELECT COALESCE(u.first_name, u.username) FROM stock_movements m JOIN users u ON u.id = m.performed_by WHERE m.id = ${t}.record_id)
  END AS staff_name`;
