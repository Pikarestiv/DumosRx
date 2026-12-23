import { query, getActiveStoreId } from "@/lib/db/core";
import { CRASH_REPORT_QUEUE_ROW_SQL } from "@/lib/db/crash-report-sync";
import { RECORD_DETAIL_SQL, VISIBLE_CHANGE_SQL } from "./sync-activity-sql";

export const SYNC_ACTIVITY_LIMIT = 50;
export const TYPE_GROUPING_THRESHOLD = 10;

export interface RecordDetail {
  table_name: string;
  record_id: string;
  record_name: string | null;
  amount: number | null;
  item_count: number | null;
  quantity: number | null;
  movement_type: string | null;
  staff_name: string | null;
}

export interface SyncActivityRow extends RecordDetail {
  id: number;
  operation: string;
  created_at: string | null;
  retry_count: number;
  next_retry_at: string | null;
  last_error: string | null;
}

export interface FailureGroupRow {
  table_name: string;
  operation: string;
  last_error: string;
  attempts: number;
  count: number;
  oldest: string | null;
}

export interface TypeGroupRow {
  table_name: string;
  operation: string;
  count: number;
  amount: number | null;
  oldest: string | null;
}

export interface SyncSummarySnapshot {
  visible: number;
  queued: number;
  failures: FailureGroupRow[];
  lastReceivedAt: string | null;
}

/** Aggregates only, cheap enough for the badge on every screen. */
export async function readSyncSummary(): Promise<SyncSummarySnapshot> {
  const [totals, failures, received] = await Promise.all([
    query<{ visible: number | null; queued: number | null }>(
      `SELECT SUM(CASE WHEN ${VISIBLE_CHANGE_SQL} THEN 1 ELSE 0 END) AS visible,
              SUM(CASE WHEN NOT ${CRASH_REPORT_QUEUE_ROW_SQL} THEN 1 ELSE 0 END) AS queued
         FROM _sync_queue q`,
    ),
    query<FailureGroupRow>(
      `SELECT q.table_name, q.operation, q.last_error, MAX(COALESCE(q.retry_count, 0)) AS attempts,
              COUNT(*) AS count, MIN(q.created_at) AS oldest
         FROM _sync_queue q
        WHERE q.last_error IS NOT NULL AND ${VISIBLE_CHANGE_SQL}
        GROUP BY q.table_name, q.operation, q.last_error
        ORDER BY oldest ASC
        LIMIT ${SYNC_ACTIVITY_LIMIT}`,
    ),
    query<{ at: string | null }>(
      "SELECT MAX(last_synced_at) AS at FROM _sync_state WHERE store_id = ?",
      [getActiveStoreId() ?? ""],
    ).catch(() => [{ at: null }]),
  ]);

  return {
    visible: Number(totals[0]?.visible ?? 0),
    queued: Number(totals[0]?.queued ?? 0),
    failures: failures.map((f) => ({ ...f, attempts: Number(f.attempts), count: Number(f.count) })),
    lastReceivedAt: received[0]?.at ?? null,
  };
}

const ROW_SELECT = `SELECT q.id, q.table_name, q.record_id, q.operation, q.created_at,
       COALESCE(q.retry_count, 0) AS retry_count, q.next_retry_at, q.last_error,
       ${RECORD_DETAIL_SQL("q")}
  FROM _sync_queue q`;

/** Waiting changes oldest first, then the ones that already failed. */
export async function readQueuedChanges(tableName?: string): Promise<SyncActivityRow[]> {
  const scope = tableName ? "AND q.table_name = ?" : "";
  return query<SyncActivityRow>(
    `${ROW_SELECT}
      WHERE ${VISIBLE_CHANGE_SQL} ${scope}
      ORDER BY CASE WHEN q.last_error IS NULL THEN 0 ELSE 1 END, q.created_at ASC
      LIMIT ${SYNC_ACTIVITY_LIMIT}`,
    tableName ? [tableName] : [],
  );
}

export async function readFailureRows(tableName: string, operation: string, errors: string[]): Promise<SyncActivityRow[]> {
  if (errors.length === 0) return [];
  return query<SyncActivityRow>(
    `${ROW_SELECT}
      WHERE q.table_name = ? AND q.operation = ? AND q.last_error IN (${errors.map(() => "?").join(", ")})
        AND ${VISIBLE_CHANGE_SQL}
      ORDER BY q.created_at ASC
      LIMIT ${SYNC_ACTIVITY_LIMIT}`,
    [tableName, operation, ...errors],
  );
}

export async function readTypeGroups(): Promise<TypeGroupRow[]> {
  const rows = await query<TypeGroupRow>(
    `SELECT q.table_name, q.operation, COUNT(*) AS count,
            SUM(CASE WHEN q.table_name = 'sales' THEN (SELECT total_amount FROM sales s WHERE s.id = q.record_id) END) AS amount,
            MIN(q.created_at) AS oldest
       FROM _sync_queue q
      WHERE q.last_error IS NULL AND ${VISIBLE_CHANGE_SQL}
      GROUP BY q.table_name, q.operation
      ORDER BY oldest ASC
      LIMIT ${SYNC_ACTIVITY_LIMIT}`,
  );
  return rows.map((r) => ({ ...r, count: Number(r.count) }));
}

export async function readRecordDetails(
  records: Array<{ table_name: string; record_id: string }>,
): Promise<RecordDetail[]> {
  if (records.length === 0) return [];
  const values = records.map(() => "(?, ?)").join(", ");
  return query<RecordDetail>(
    `WITH r(table_name, record_id) AS (VALUES ${values})
     SELECT r.table_name, r.record_id, ${RECORD_DETAIL_SQL("r")} FROM r`,
    records.flatMap((r) => [r.table_name, r.record_id]),
  );
}
