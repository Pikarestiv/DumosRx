import { query } from "@/lib/db/core";
import { softDelete } from "@/lib/db/base-helpers";

export interface TimelineEvent {
  at: string | null;
  kind: "registered" | "movement" | "transferred_in" | "continued_at";
  label: string;
  quantity?: number;
}

interface UnitRow {
  id: string;
  created_at: string | null;
  registered_via: string | null;
  source_unit_id: string | null;
  store_id: string | null;
  identity_status: string | null;
}

const MOVEMENT_LABEL: Record<string, string> = {
  sale: "Sold",
  return: "Returned",
  transfer_out: "Transferred out",
  transfer_in: "Transferred in",
  adjustment: "Adjusted",
  unit_attribution: "Attributed",
};

// A device's history across the transfer chain (device-tracking design 6.7); times are rendered by the caller with formatDateSafe.
export async function getUnitTimeline(unitId: string): Promise<TimelineEvent[]> {
  const chain: UnitRow[] = [];
  let cursor: string | null = unitId;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const rows: UnitRow[] = await query<UnitRow>("SELECT id, created_at, registered_via, source_unit_id, store_id, identity_status FROM inventory_units WHERE id = ?", [cursor]);
    const row = rows[0];
    if (!row) break;
    chain.unshift(row);
    cursor = row.source_unit_id;
  }
  const heirs = await query<UnitRow>("SELECT id, created_at, registered_via, source_unit_id, store_id, identity_status FROM inventory_units WHERE source_unit_id = ? AND _deleted = 0", [unitId]);

  const events: TimelineEvent[] = [];
  for (const unit of chain) {
    events.push(unit.source_unit_id
      ? { at: unit.created_at, kind: "transferred_in", label: "Arrived at this branch by transfer" }
      : { at: unit.created_at, kind: "registered", label: `Registered (${unit.registered_via ?? "stock"})` });
    const moves = await query<{ movement_type: string; quantity: number; movement_date: string | null; created_at: string | null; reason: string | null }>(
      "SELECT movement_type, quantity, movement_date, created_at, reason FROM stock_movements WHERE inventory_unit_id = ? AND _deleted = 0 ORDER BY COALESCE(movement_date, created_at)",
      [unit.id],
    );
    for (const m of moves) {
      events.push({ at: m.movement_date ?? m.created_at, kind: "movement", quantity: Number(m.quantity), label: `${MOVEMENT_LABEL[m.movement_type] ?? m.movement_type}${m.reason ? `: ${m.reason}` : ""}` });
    }
  }
  for (const heir of heirs) events.push({ at: heir.created_at, kind: "continued_at", label: "Continues at another branch" });
  return events.sort((a, b) => String(a.at ?? "").localeCompare(String(b.at ?? "")));
}

export class UnitHasHistoryError extends Error {
  constructor() {
    super("This device has sales or stock movements, so its registration can't be removed. Fix the number instead.");
    this.name = "UnitHasHistoryError";
  }
}

// Removing a registration is only allowed before the device has any movement (device-tracking design 6.2 step 6, 7.5).
export async function removeUnitRegistration(unitId: string): Promise<void> {
  const [row] = await query<{ n: number }>("SELECT COUNT(*) AS n FROM stock_movements WHERE inventory_unit_id = ? AND _deleted = 0", [unitId]);
  if (Number(row?.n ?? 0) > 0) throw new UnitHasHistoryError();
  await softDelete("inventory_units", unitId);
}
