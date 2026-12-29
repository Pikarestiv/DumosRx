const REASON_NAMES = new Map<string, string>([
  ["forbidden", "Not allowed for this session"],
  ["permission_denied", "The signed-in user can't reach this store"],
  ["unsupported_operation", "The server doesn't sync this table"],
  ["quantity_received_exceeds_ordered", "Received more than the order allows"],
  ["draft_locked", "The draft is locked"],
  ["version_conflict", "Another device changed it first"],
  ["stale_timestamp", "An older edit arrived after a newer one"],
  ["email_in_use", "Email already in use"],
  ["online_order_duplicate", "Online order already recorded"],
  ["sync_disabled", "Sync is turned off for this store"],
  ["sync_throttled", "Sent too often, held back for a moment"],
  ["store_limit_exceeded", "Over the plan's store limit"],
  ["server_error", "Server error while saving"],
  ["cross_store_reference", "Linked to another store, corrected"],
  ["schema_mismatch", "The app and server disagree on the table's shape"],
  ["other", "Unrecognised error on the device"],
]);

const TABLE_NAMES = new Map<string, string>([["sale_items", "Sale lines"]]);

export function syncReasonLabel(reason: string): string | null {
  return REASON_NAMES.get(reason) ?? null;
}

export function syncReasonName(reason: string): string {
  return REASON_NAMES.get(reason) ?? reason;
}

export function syncTableName(table: string): string {
  const named = TABLE_NAMES.get(table);
  if (named) return named;
  const words = table.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
