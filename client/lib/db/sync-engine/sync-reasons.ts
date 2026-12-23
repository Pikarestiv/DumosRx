export const STUCK_AFTER_ATTEMPTS = 5;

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

  return /^SQLSTATE|duplicate entry|constraint/i.test(text) ? "server_error" : "other";
}

