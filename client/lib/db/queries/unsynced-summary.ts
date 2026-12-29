import { awaitSettledTransactions, query } from "@/lib/db/core";
import { VISIBLE_CHANGE_SQL } from "./sync-activity-sql";

export interface UnsyncedSummary {
  sales: number;
  salesTotal: number;
  otherChanges: number;
  currency: string | null;
}

const SERVER_KEPT_ITS_OWN_VERSION = "('version_conflict', 'stale_timestamp', 'online_order_duplicate')";
const SALE_CHILD_TABLES = "('sale_items', 'sale_services', 'sale_item_batches', 'stock_movements', 'audit_logs', 'feedback')";

const REFUSED_SQL = `SELECT table_name, record_id FROM _sync_conflicts
  WHERE resolved_at IS NULL AND reason NOT IN ${SERVER_KEPT_ITS_OWN_VERSION}`;

const UNSENT_SALE_IDS_SQL = `SELECT record_id FROM _sync_queue WHERE table_name = 'sales' AND operation = 'INSERT'
  UNION SELECT record_id FROM (${REFUSED_SQL}) WHERE table_name = 'sales'`;

const SUMMARY_SQL = `SELECT
  (SELECT COUNT(*) FROM (${UNSENT_SALE_IDS_SQL})) AS sales,
  (SELECT COALESCE(SUM(total_amount), 0) FROM sales WHERE id IN (${UNSENT_SALE_IDS_SQL})) AS sales_total,
  (SELECT COUNT(*) FROM _sync_queue q
     WHERE ${VISIBLE_CHANGE_SQL} AND NOT (q.table_name = 'sales' AND q.record_id IN (${UNSENT_SALE_IDS_SQL})))
  + (SELECT COUNT(DISTINCT table_name || ':' || record_id) FROM (${REFUSED_SQL})
     WHERE table_name <> 'sales' AND table_name NOT IN ${SALE_CHILD_TABLES}) AS other_changes,
  COALESCE(
    (SELECT st.currency FROM sales s JOIN stores st ON st.id = s.store_id WHERE s.id IN (${UNSENT_SALE_IDS_SQL}) LIMIT 1),
    (SELECT currency FROM stores WHERE _deleted = 0 OR _deleted IS NULL LIMIT 1)
  ) AS currency`;

/** What a store switch would destroy: queued or cloud-refused sales, and every other change still unsent. */
export async function getUnsyncedSummary(): Promise<UnsyncedSummary> {
  await awaitSettledTransactions();
  const [row] = await query<{ sales: number; sales_total: number; other_changes: number; currency: string | null }>(
    SUMMARY_SQL,
  );
  return {
    sales: Number(row?.sales ?? 0),
    salesTotal: Number(row?.sales_total ?? 0),
    otherChanges: Number(row?.other_changes ?? 0),
    currency: row?.currency ?? null,
  };
}

export const hasUnsyncedChanges = (summary: UnsyncedSummary) => summary.sales > 0 || summary.otherChanges > 0;
