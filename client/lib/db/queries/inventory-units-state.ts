import { query } from "@/lib/db/core";
import { normaliseImei, normaliseSerial } from "@/lib/units/identifier-normalise";

export type UnitIdentityState = "verified" | "pending" | "conflict";
export type UnitStockState = "in_stock" | "sold" | "transferred" | "written_off" | "voided" | "sold_twice" | "over_returned";

export interface UnitState {
  id: string;
  store_id: string | null;
  product_id: string;
  stock_batch_id: string | null;
  imei_1: string | null;
  imei_2: string | null;
  serial_number: string | null;
  on_hand: number;
  superseded: boolean;
  identity: UnitIdentityState;
  stock: UnitStockState;
  unconfirmed: boolean;
  live: boolean;
  sellableByPick: boolean;
  sellableByScan: boolean;
}

interface UnitRow {
  id: string;
  store_id: string | null;
  product_id: string;
  stock_batch_id: string | null;
  imei_1: string | null;
  imei_2: string | null;
  serial_number: string | null;
  identity_status: string | null;
  source_unit_id: string | null;
  _deleted: number;
  _synced: number;
  movement_sum: number;
  last_type: string | null;
  superseded: number;
  queued: number;
  source_verified: number;
  unconfirmed: number;
}

// Derived on read (device-tracking design 4.4): nothing about a device's stock or availability is stored.
const UNIT_STATE_SQL = `
  SELECT u.id, u.store_id, u.product_id, u.stock_batch_id, u.imei_1, u.imei_2, u.serial_number,
         u.identity_status, u.source_unit_id, u._deleted, u._synced,
         COALESCE((SELECT SUM(m.quantity) FROM stock_movements m WHERE m.inventory_unit_id = u.id AND m._deleted = 0), 0) AS movement_sum,
         (SELECT m.movement_type FROM stock_movements m WHERE m.inventory_unit_id = u.id AND m._deleted = 0 AND m.quantity < 0
            ORDER BY m.movement_date DESC, m.created_at DESC LIMIT 1) AS last_type,
         EXISTS (SELECT 1 FROM inventory_units h WHERE h.source_unit_id = u.id AND h._deleted = 0) AS superseded,
         EXISTS (SELECT 1 FROM _sync_queue q WHERE q.table_name = 'inventory_units' AND q.record_id = u.id) AS queued,
         EXISTS (SELECT 1 FROM inventory_units s WHERE s.id = u.source_unit_id AND s.identity_status = 'verified'
                   AND COALESCE(s.imei_1, '') = COALESCE(u.imei_1, '') AND COALESCE(s.imei_2, '') = COALESCE(u.imei_2, '')
                   AND COALESCE(s.serial_number, '') = COALESCE(u.serial_number, '')) AS source_verified,
         EXISTS (SELECT 1 FROM stock_movements a WHERE a.product_id = u.product_id AND a.status = 'needs_attribution'
                   AND a._deleted = 0 AND (a.store_id = u.store_id OR a.store_id IS NULL)) AS unconfirmed
    FROM inventory_units u`;

function toState(r: UnitRow): UnitState {
  const onHand = (r._deleted ? 0 : 1) + Number(r.movement_sum ?? 0);
  const live = onHand >= 1 && !r.superseded;
  const verifiedHere = r.identity_status === "verified" && Number(r._synced) === 1 && !r.queued;
  const inherited = Boolean(r.source_unit_id) && Boolean(r.source_verified) && r.identity_status !== "conflict";
  const identity: UnitIdentityState = r.identity_status === "conflict" ? "conflict" : verifiedHere || inherited ? "verified" : "pending";
  const stock: UnitStockState = r._deleted
    ? "voided"
    : onHand < 0
      ? "sold_twice"
      : onHand > 1
        ? "over_returned"
        : onHand === 1 && !r.superseded
          ? "in_stock"
          : r.superseded || r.last_type === "transfer_out"
            ? "transferred"
            : r.last_type === "sale"
              ? "sold"
              : "written_off";
  const unconfirmed = Boolean(r.unconfirmed);
  return {
    id: r.id, store_id: r.store_id, product_id: r.product_id, stock_batch_id: r.stock_batch_id,
    imei_1: r.imei_1, imei_2: r.imei_2, serial_number: r.serial_number,
    on_hand: onHand, superseded: Boolean(r.superseded), identity, stock, unconfirmed, live,
    sellableByPick: live && identity === "verified" && !unconfirmed,
    sellableByScan: live && identity === "verified",
  };
}

export async function getUnitStates(ids: string[]): Promise<UnitState[]> {
  if (ids.length === 0) return [];
  const rows = await query<UnitRow>(`${UNIT_STATE_SQL} WHERE u.id IN (${ids.map(() => "?").join(", ")})`, ids);
  return rows.map(toState);
}

export async function getProductUnits(productId: string, storeId: string | null): Promise<UnitState[]> {
  const rows = await query<UnitRow>(
    `${UNIT_STATE_SQL} WHERE u.product_id = ? AND (? IS NULL OR u.store_id = ?) ORDER BY u.created_at`,
    [productId, storeId, storeId],
  );
  return rows.map(toState);
}

// Scan lookup across the three identifier columns (device-tracking design 6.3 step 2).
export async function findUnitsByIdentifier(raw: string): Promise<UnitState[]> {
  const imei = normaliseImei(raw);
  const serial = normaliseSerial(raw);
  const rows = await query<UnitRow>(
    `${UNIT_STATE_SQL} WHERE u.imei_1 = ? OR u.imei_2 = ? OR u.serial_number = ? ORDER BY u.created_at DESC`,
    [imei ?? "", imei ?? "", serial ?? ""],
  );
  return rows.map(toState);
}

// Stock with no device named yet, per batch; below zero means stock left without a device and needs attribution.
export async function unregisteredCapacity(batchId: string): Promise<number> {
  const [row] = await query<{ quantity: number | null; live: number }>(
    `SELECT b.quantity,
            (SELECT COUNT(*) FROM inventory_units u WHERE u.stock_batch_id = b.id AND u._deleted = 0
               AND NOT EXISTS (SELECT 1 FROM inventory_units h WHERE h.source_unit_id = u.id AND h._deleted = 0)
               AND 1 + COALESCE((SELECT SUM(m.quantity) FROM stock_movements m WHERE m.inventory_unit_id = u.id AND m._deleted = 0), 0) >= 1) AS live
       FROM stock_batches b WHERE b.id = ?`,
    [batchId],
  );
  return row ? Number(row.quantity ?? 0) - Number(row.live) : 0;
}
