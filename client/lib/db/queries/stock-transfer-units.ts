import { query } from "@/lib/db/core";
import { insert } from "@/lib/db/base-helpers";
import { getUnitStates } from "./inventory-units-state";

export interface DrawnUnit {
  batchId: string;
  qty: number;
  cost: number;
  unitId: string;
  expiry: string | null;
}

// Only live, verified devices of this product in the source store can move (device-tracking design 6.4).
export async function drawUnitsForTransfer(unitIds: string[], productId: string, sourceStoreId: string): Promise<DrawnUnit[]> {
  if (new Set(unitIds).size !== unitIds.length) throw new Error("A device was picked twice.");
  const states = await getUnitStates(unitIds);
  const batchIds = [...new Set(states.map((s) => s.stock_batch_id).filter((v): v is string => Boolean(v)))];
  const batches = new Map(
    (batchIds.length
      ? await query<{ id: string; cost_price: number | null; expiry_date: string | null }>(
          `SELECT id, cost_price, expiry_date FROM stock_batches WHERE id IN (${batchIds.map(() => "?").join(", ")})`,
          batchIds,
        )
      : []
    ).map((b) => [b.id, b]),
  );
  return unitIds.map((id) => {
    const unit = states.find((s) => s.id === id);
    if (!unit || unit.product_id !== productId || unit.store_id !== sourceStoreId || !unit.live || unit.identity !== "verified" || !unit.stock_batch_id) {
      throw new Error("Only devices in stock here and checked by the cloud can be transferred.");
    }
    const batch = batches.get(unit.stock_batch_id);
    return { batchId: unit.stock_batch_id, qty: 1, cost: Number(batch?.cost_price ?? 0), unitId: id, expiry: batch?.expiry_date ?? null };
  });
}

// The destination row is the same verified device continuing: same identifiers, source_unit_id set, verified by inheritance.
export async function continueUnitsAtDestination(params: {
  unitIds: string[];
  destProductId: string;
  destBatchId: string;
  destStoreId: string;
  transferId: string;
  performedBy: string | null;
}): Promise<string[]> {
  const states = await getUnitStates(params.unitIds);
  const created: string[] = [];
  for (const unit of states) {
    created.push(await insert("inventory_units", {
      store_id: params.destStoreId,
      product_id: params.destProductId,
      stock_batch_id: params.destBatchId,
      imei_1: unit.imei_1,
      imei_2: unit.imei_2,
      serial_number: unit.serial_number,
      source_unit_id: unit.id,
      registered_via: "transfer",
      registered_reference_id: params.transferId,
      registered_by: params.performedBy,
      identity_status: null,
    }, { storeId: params.destStoreId }));
  }
  return created;
}
