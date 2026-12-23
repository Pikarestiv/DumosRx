import { query } from "@/lib/db/core";
import { atomically } from "@/lib/db/atomically";
import { insert, update } from "@/lib/db/base-helpers";
import { getUnitStates } from "./inventory-units-state";

export const NEEDS_ATTRIBUTION_STATUS = "needs_attribution";
export const ATTRIBUTED_STATUS = "attributed";
export { UNIT_ATTRIBUTION_MOVEMENT_TYPE } from "@/lib/db/movement-types";
import { UNIT_ATTRIBUTION_MOVEMENT_TYPE } from "@/lib/db/movement-types";

interface SourceMovement {
  id: string;
  product_id: string;
  quantity: number;
  status: string | null;
  store_id: string | null;
}

async function attributedSoFar(sourceId: string): Promise<number> {
  const [row] = await query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM stock_movements WHERE reference_id = ? AND movement_type = ? AND inventory_unit_id IS NOT NULL AND _deleted = 0`,
    [sourceId, UNIT_ATTRIBUTION_MOVEMENT_TYPE],
  );
  return Number(row?.n ?? 0);
}

// Ties a stock change that named no device to the devices it involved: per device a +1 on its batch with no unit and a −1 with the unit,
// both 'unit_attribution', so the batch nets to zero (device-tracking design 6.6 step 3).
export async function attributeShortfall(sourceMovementId: string, unitIds: string[], performedBy: string | null): Promise<{ remaining: number }> {
  return atomically(async () => {
    const [source] = await query<SourceMovement>(
      "SELECT id, product_id, quantity, status, store_id FROM stock_movements WHERE id = ? AND _deleted = 0",
      [sourceMovementId],
    );
    if (!source || source.status !== NEEDS_ATTRIBUTION_STATUS) throw new Error("This count shortfall is already settled.");
    const outstanding = Math.abs(Number(source.quantity)) - (await attributedSoFar(source.id));
    if (unitIds.length === 0 || unitIds.length > outstanding) throw new Error(`Tick up to ${outstanding} missing device(s).`);

    const states = await getUnitStates(unitIds);
    for (const id of unitIds) {
      const unit = states.find((s) => s.id === id);
      if (!unit || unit.product_id !== source.product_id || !unit.live) throw new Error("Only devices of this product still shown in stock can be ticked as missing.");
      await writePair(unit.stock_batch_id, unit.product_id, unit.id, source.id, performedBy, source.store_id, "Missing at count");
    }

    const remaining = outstanding - unitIds.length;
    if (remaining === 0) await update("stock_movements", source.id, { status: ATTRIBUTED_STATUS });
    return { remaining };
  });
}

// Sold twice, wrong device recorded: move the exit from the device that is still here to the one the customer actually got.
export async function reassignSale(saleMovementId: string, wrongUnitId: string, rightUnitId: string, performedBy: string | null): Promise<void> {
  await atomically(async () => {
    const [states, [sale]] = await Promise.all([
      getUnitStates([wrongUnitId, rightUnitId]),
      query<{ id: string; store_id: string | null }>("SELECT id, store_id FROM stock_movements WHERE id = ?", [saleMovementId]),
    ]);
    const wrong = states.find((s) => s.id === wrongUnitId);
    const right = states.find((s) => s.id === rightUnitId);
    if (!sale || !wrong || !right || wrong.product_id !== right.product_id || !right.live) {
      throw new Error("Pick a device of the same product that is still shown in stock.");
    }
    await insertAttribution(wrong.stock_batch_id, wrong.product_id, wrong.id, 1, sale.id, performedBy, sale.store_id, "Reassigned: sold twice");
    await insertAttribution(right.stock_batch_id, right.product_id, right.id, -1, sale.id, performedBy, sale.store_id, "Reassigned: sold twice");
  });
}

async function writePair(batchId: string | null, productId: string, unitId: string, referenceId: string, performedBy: string | null, storeId: string | null, reason: string) {
  await insertAttribution(batchId, productId, null, 1, referenceId, performedBy, storeId, reason);
  await insertAttribution(batchId, productId, unitId, -1, referenceId, performedBy, storeId, reason);
}

async function insertAttribution(batchId: string | null, productId: string, unitId: string | null, quantity: number, referenceId: string, performedBy: string | null, storeId: string | null, reason: string) {
  await insert("stock_movements", {
    product_id: productId,
    stock_batch_id: batchId,
    inventory_unit_id: unitId,
    movement_type: UNIT_ATTRIBUTION_MOVEMENT_TYPE,
    quantity,
    unit_cost: 0,
    total_cost: 0,
    reference_id: referenceId,
    reference_type: "unit_attribution",
    reason,
    performed_by: performedBy,
    movement_date: new Date().toISOString(),
    ...(storeId ? { store_id: storeId } : {}),
  }, storeId ? { storeId } : undefined);
}
