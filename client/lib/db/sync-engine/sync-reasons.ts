/** Matches sync-queue.ts's SYNC_FAILURE_REPORT_THRESHOLD: an item at or
 *  past this has exhausted its retries and is not moving on its own. */
export const STUCK_AFTER_ATTEMPTS = 5;

/** Mirrors the server's canonical list. Sending the raw driver error would
 *  put customer names and amounts in transit and in any request log. */
const KNOWN_REASONS = [
  "forbidden",
  "permission_denied",
  "unsupported_operation",
  "quantity_received_exceeds_ordered",
  "draft_locked",
  "online_order_duplicate",
  "version_conflict",
  "stale_timestamp",
  "email_in_use",
  "sync_disabled",
  "sync_throttled",
  "store_limit_exceeded",
  "schema_mismatch",
];

export function canonicaliseReason(raw: string | null): string {
  const text = (raw ?? "").replace(/^\[REPORTED\]\s*/, "").trim();

  if (KNOWN_REASONS.includes(text)) {
    return text;
  }

  // A driver error embeds the failing SQL and its bindings, so nothing of it
  // is sent — only the fact that it was not a recognised refusal.
  return /^SQLSTATE|duplicate entry|constraint/i.test(text) ? "server_error" : "other";
}

