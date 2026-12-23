import { generateId, getActiveStoreId, query } from "@/lib/db/core";
import { atomically } from "@/lib/db/atomically";
import { insert, update } from "@/lib/db/base-helpers";
import { imeiWarnings, normaliseImei, normaliseSerial, type ImeiWarning } from "@/lib/units/identifier-normalise";
import { findUnitsByIdentifier, unregisteredCapacity } from "./inventory-units-state";

export type UnitTracking = "imei" | "serial";
export type RegisteredVia = "stock" | "purchase_order" | "pos" | "transfer" | "return";

export interface UnitEntry {
  imei_1?: string | null;
  imei_2?: string | null;
  serial_number?: string | null;
  checkDigitConfirmed?: boolean;
}

export interface UnitEntryProblem {
  index: number;
  reason: "missing_identifier" | "same_imei_twice" | "live_here" | "duplicate_in_list" | "check_digit" | "capacity";
  warnings?: ImeiWarning[];
}

export class UnitRegistrationError extends Error {
  constructor(public readonly problems: UnitEntryProblem[]) {
    super("Some devices could not be registered.");
    this.name = "UnitRegistrationError";
  }
}

function normalised(entry: UnitEntry, tracking: UnitTracking) {
  const imei_1 = normaliseImei(entry.imei_1);
  const imei_2 = normaliseImei(entry.imei_2);
  const serial_number = normaliseSerial(entry.serial_number);
  return { imei_1, imei_2, serial_number, primary: tracking === "imei" ? imei_1 : serial_number };
}

// Local checks before saving (device-tracking design 6.2 step 3); the cloud check runs on push.
export async function validateUnitEntries(batchId: string, tracking: UnitTracking, entries: UnitEntry[], options: { ignoreCapacity?: boolean } = {}): Promise<UnitEntryProblem[]> {
  const problems: UnitEntryProblem[] = [];
  const seen = new Set<string>();
  const capacity = options.ignoreCapacity ? Infinity : await unregisteredCapacity(batchId);

  for (const [index, entry] of entries.entries()) {
    const n = normalised(entry, tracking);
    if (!n.primary) {
      problems.push({ index, reason: "missing_identifier" });
      continue;
    }
    if (n.imei_1 && n.imei_1 === n.imei_2) problems.push({ index, reason: "same_imei_twice" });
    for (const imei of [n.imei_1, n.imei_2].filter((v): v is string => Boolean(v))) {
      const warnings = imeiWarnings(imei);
      if (warnings.length > 0 && !entry.checkDigitConfirmed) problems.push({ index, reason: "check_digit", warnings });
    }
    const keys = [n.imei_1, n.imei_2, n.serial_number].filter((v): v is string => Boolean(v));
    if (keys.some((k) => seen.has(k))) problems.push({ index, reason: "duplicate_in_list" });
    keys.forEach((k) => seen.add(k));
    for (const key of keys) {
      if ((await findUnitsByIdentifier(key)).some((u) => u.live && u.stock !== "voided")) {
        problems.push({ index, reason: "live_here" });
        break;
      }
    }
    if (index >= capacity) problems.push({ index, reason: "capacity" });
  }
  return problems;
}

// One local transaction of inserts, no movement: the batch's purchase already counted the stock. Each row waits for the cloud check.
export async function registerUnits(params: {
  productId: string;
  batchId: string;
  tracking: UnitTracking;
  entries: UnitEntry[];
  registeredVia: RegisteredVia;
  registeredBy: string | null;
  referenceId?: string | null;
  storeId?: string | null;
}): Promise<string[]> {
  const problems = await validateUnitEntries(params.batchId, params.tracking, params.entries, { ignoreCapacity: params.registeredVia === "return" });
  if (problems.length > 0) throw new UnitRegistrationError(problems);

  const storeId = params.storeId ?? getActiveStoreId();
  return atomically(async () => {
    const ids: string[] = [];
    for (const entry of params.entries) {
      const n = normalised(entry, params.tracking);
      const id = generateId();
      await insert("inventory_units", {
        id,
        store_id: storeId,
        product_id: params.productId,
        stock_batch_id: params.batchId,
        imei_1: n.imei_1,
        imei_2: n.imei_2,
        serial_number: n.serial_number,
        registered_via: params.registeredVia,
        registered_reference_id: params.referenceId ?? null,
        registered_by: params.registeredBy,
        identity_status: null,
      }, { storeId: storeId ?? undefined });
      ids.push(id);
    }
    return ids;
  });
}

// An identifier correction makes the device wait for the cloud check again.
export async function correctUnitIdentifiers(unitId: string, entry: UnitEntry, tracking: UnitTracking): Promise<void> {
  const n = normalised(entry, tracking);
  if (!n.primary) throw new UnitRegistrationError([{ index: 0, reason: "missing_identifier" }]);
  await update("inventory_units", unitId, { imei_1: n.imei_1, imei_2: n.imei_2, serial_number: n.serial_number, identity_status: null });
}

export async function productUnitTracking(productId: string): Promise<UnitTracking | null> {
  const [row] = await query<{ unit_tracking: string | null }>("SELECT unit_tracking FROM products WHERE id = ?", [productId]).catch(() => []);
  return row?.unit_tracking === "imei" || row?.unit_tracking === "serial" ? row.unit_tracking : null;
}
