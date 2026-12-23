import { query } from "@/lib/db/core";
import { CRASH_REPORT_QUEUE_ROW_SQL } from "@/lib/db/crash-report-sync";
import { STUCK_AFTER_ATTEMPTS } from "@/lib/db/sync-engine/queue-state";

export const SYNC_ACTIVITY_LIMIT = 50;

export interface SyncActivityRow {
  id: number;
  table_name: string;
  record_id: string;
  operation: string;
  created_at: string | null;
  retry_count: number;
  next_retry_at: string | null;
  last_error: string | null;
  record_name: string | null;
}

export interface SyncActivityCounts {
  total: number;
  pending: number;
  retrying: number;
  stuck: number;
  duePending: number;
  dueRetrying: number;
}

export interface SyncActivitySnapshot {
  rows: SyncActivityRow[];
  counts: SyncActivityCounts;
}

const NOT_CRASH_REPORT = `NOT ${CRASH_REPORT_QUEUE_ROW_SQL}`;

const DUE_SQL = "(q.next_retry_at IS NULL OR q.next_retry_at <= ?)";

const RECORD_NAME_SQL = `CASE q.table_name
    WHEN 'products' THEN (SELECT name FROM products WHERE id = q.record_id)
    WHEN 'stock_batches' THEN (
      SELECT TRIM(COALESCE(p.name, '') || CASE WHEN sb.batch_number IS NOT NULL AND sb.batch_number <> '' THEN ' · ' || sb.batch_number ELSE '' END)
        FROM stock_batches sb LEFT JOIN products p ON p.id = sb.product_id WHERE sb.id = q.record_id)
    WHEN 'stock_movements' THEN (
      SELECT p.name FROM stock_movements sm JOIN products p ON p.id = sm.product_id WHERE sm.id = q.record_id)
    WHEN 'sales' THEN (SELECT transaction_number FROM sales WHERE id = q.record_id)
    WHEN 'customers' THEN (
      SELECT TRIM(first_name || ' ' || COALESCE(last_name, '')) FROM customers WHERE id = q.record_id)
    WHEN 'suppliers' THEN (SELECT name FROM suppliers WHERE id = q.record_id)
    WHEN 'categories' THEN (SELECT name FROM categories WHERE id = q.record_id)
  END`;

export async function readSyncActivity(now = new Date()): Promise<SyncActivitySnapshot> {
  const [rows, totals] = await Promise.all([
    query<SyncActivityRow>(
      `SELECT q.id, q.table_name, q.record_id, q.operation, q.created_at,
              COALESCE(q.retry_count, 0) AS retry_count, q.next_retry_at, q.last_error,
              ${RECORD_NAME_SQL} AS record_name
         FROM _sync_queue q
        WHERE ${NOT_CRASH_REPORT}
        ORDER BY COALESCE(q.retry_count, 0) DESC, q.created_at ASC
        LIMIT ?`,
      [SYNC_ACTIVITY_LIMIT],
    ),
    query<Record<keyof SyncActivityCounts, number | null>>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN COALESCE(q.retry_count, 0) = 0 THEN 1 ELSE 0 END) AS pending,
              SUM(CASE WHEN COALESCE(q.retry_count, 0) BETWEEN 1 AND ? THEN 1 ELSE 0 END) AS retrying,
              SUM(CASE WHEN COALESCE(q.retry_count, 0) >= ? THEN 1 ELSE 0 END) AS stuck,
              SUM(CASE WHEN COALESCE(q.retry_count, 0) = 0 AND ${DUE_SQL} THEN 1 ELSE 0 END) AS duePending,
              SUM(CASE WHEN COALESCE(q.retry_count, 0) BETWEEN 1 AND ? AND ${DUE_SQL} THEN 1 ELSE 0 END) AS dueRetrying
         FROM _sync_queue q
        WHERE ${NOT_CRASH_REPORT}`,
      [
        STUCK_AFTER_ATTEMPTS - 1,
        STUCK_AFTER_ATTEMPTS,
        now.toISOString(),
        STUCK_AFTER_ATTEMPTS - 1,
        now.toISOString(),
      ],
    ),
  ]);

  const row = totals[0];

  return {
    rows: rows.map((r) => ({ ...r, retry_count: Number(r.retry_count ?? 0) })),
    counts: {
      total: Number(row?.total ?? 0),
      pending: Number(row?.pending ?? 0),
      retrying: Number(row?.retrying ?? 0),
      stuck: Number(row?.stuck ?? 0),
      duePending: Number(row?.duePending ?? 0),
      dueRetrying: Number(row?.dueRetrying ?? 0),
    },
  };
}
