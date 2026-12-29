import { query } from "../core";
import { drainDeliveredAges, type DeliveredAges } from "./delivery-age";
import { canonicaliseReason, STUCK_AFTER_ATTEMPTS } from "./sync-reasons";

export { canonicaliseReason, STUCK_AFTER_ATTEMPTS };

const MAX_REPORTED_ITEMS = 50;

export interface QueueStateReport {
  queue_depth: number;
  /** The age of the oldest edit still waiting, in seconds; null when the
   *  queue is empty, which is not the same as everything arriving at once. */
  oldest_queued_seconds: number | null;
  /** Ages of the edits delivered since the last report, or null if none. */
  delivered_ages: DeliveredAges | null;
  stuck_count: number;
  stuck: Array<{
    table_name: string;
    record_id: string;
    attempts: number;
    reason: string;
  }>;
}

// What this device has sitting in `_sync_queue`.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-sync-engine-queue-state-L54
function queuedSeconds(oldest: string | null): number | null {
  const queuedAt = oldest === null ? NaN : Date.parse(oldest);

  return Number.isFinite(queuedAt) ? Math.max(0, Math.round((Date.now() - queuedAt) / 1000)) : null;
}

export async function buildQueueStateReport(storeId: string | null): Promise<QueueStateReport | null> {
  if (!storeId) {
    return null;
  }

  try {
    const depth = await query<{ count: number; oldest: string | null }>(
      "SELECT COUNT(*) AS count, MIN(created_at) AS oldest FROM _sync_queue",
    );

    const stuckCount = await query<{ count: number }>(
      "SELECT COUNT(*) AS count FROM _sync_queue WHERE retry_count >= ?",
      [STUCK_AFTER_ATTEMPTS],
    );

    const stuck = await query<{
      table_name: string;
      record_id: string;
      retry_count: number | null;
      last_error: string | null;
    }>(
      `SELECT table_name, record_id, retry_count, last_error
       FROM _sync_queue
       WHERE retry_count >= ?
       ORDER BY retry_count DESC
       LIMIT ?`,
      [STUCK_AFTER_ATTEMPTS, MAX_REPORTED_ITEMS],
    );

    return {
      queue_depth: Number(depth[0]?.count ?? 0),
      oldest_queued_seconds: queuedSeconds(depth[0]?.oldest ?? null),
      delivered_ages: drainDeliveredAges(),
      stuck_count: Number(stuckCount[0]?.count ?? 0),
      stuck: stuck.map((item) => ({
        table_name: item.table_name,
        record_id: item.record_id,
        attempts: Number(item.retry_count ?? 0),
        reason: canonicaliseReason(item.last_error),
      })),
    };
  } catch (err) {
    // Reporting must never be able to fail a sync.
    console.warn("[Sync] Could not build queue state report", err);
    return null;
  }
}
