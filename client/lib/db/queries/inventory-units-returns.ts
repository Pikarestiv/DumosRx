import { query } from "@/lib/db/core";
import { atomically } from "@/lib/db/atomically";
import { insert } from "@/lib/db/base-helpers";
import { getUnitStates } from "./inventory-units-state";

export interface UnitReturnParams {
  saleId: string;
  returnId: string;
  restockUnitIds: string[];
  faultyUnitIds: string[];
  damageReason?: string;
  performedBy: string | null;
}

// Device returns (device-tracking design 6.5): +1 on the device's batch; a faulty one is then written off with −1, both carrying the device.
export async function recordUnitReturns(p: UnitReturnParams): Promise<void> {
  const all = [...p.restockUnitIds, ...p.faultyUnitIds];
  if (all.length === 0) return;
  if (new Set(all).size !== all.length) throw new Error("A device was ticked twice.");

  await atomically(async () => {
    const soldHere = new Set(
      (await query<{ inventory_unit_id: string }>(
        `SELECT inventory_unit_id FROM stock_movements WHERE reference_id = ? AND movement_type = 'sale' AND inventory_unit_id IS NOT NULL AND _deleted = 0`,
        [p.saleId],
      )).map((r) => r.inventory_unit_id),
    );
    const states = await getUnitStates(all);
    const now = new Date().toISOString();
    for (const id of all) {
      const unit = states.find((s) => s.id === id);
      if (!unit || !soldHere.has(id)) throw new Error("Only devices sold on this sale can be returned against it.");
      const [batch] = await query<{ cost_price: number | null }>("SELECT cost_price FROM stock_batches WHERE id = ?", [unit.stock_batch_id ?? ""]);
      const cost = Number(batch?.cost_price ?? 0);
      const base = {
        product_id: unit.product_id,
        stock_batch_id: unit.stock_batch_id,
        inventory_unit_id: unit.id,
        reference_id: p.returnId,
        reference_type: "return",
        performed_by: p.performedBy,
        movement_date: now,
        unit_cost: cost,
        total_cost: cost,
      };
      await insert("stock_movements", { ...base, movement_type: "return", quantity: 1, reason: "Customer return" }, { correlationId: p.returnId });
      if (p.faultyUnitIds.includes(id)) {
        await insert("stock_movements", { ...base, movement_type: "adjustment", quantity: -1, reason: `Damage: ${p.damageReason || "returned faulty"}` }, { correlationId: p.returnId });
      }
    }
  });
}

// A return from the existing dialog, which has no device ticks yet: unambiguous only when every device still out on that line comes back.
export async function returnSaleLineDevices(p: {
  saleId: string;
  productId: string;
  returnId: string;
  quantity: number;
  discardQuantity: number;
  damageReason?: string;
  performedBy: string | null;
}): Promise<boolean> {
  const rows = await query<{ inventory_unit_id: string }>(
    `SELECT DISTINCT inventory_unit_id FROM stock_movements WHERE reference_id = ? AND product_id = ? AND movement_type = 'sale' AND inventory_unit_id IS NOT NULL AND _deleted = 0`,
    [p.saleId, p.productId],
  );
  if (rows.length === 0) return false;
  const out = (await getUnitStates(rows.map((r) => r.inventory_unit_id))).filter((u) => u.on_hand <= 0).map((u) => u.id);
  const discard = Math.min(p.discardQuantity, p.quantity);
  if (p.quantity !== out.length || (discard !== 0 && discard !== out.length)) {
    throw new Error("Return every device on this line together, all restocked or all faulty. Returning some devices of a line needs the device picker, which is coming.");
  }
  await recordUnitReturns({
    saleId: p.saleId,
    returnId: p.returnId,
    restockUnitIds: discard === 0 ? out : [],
    faultyUnitIds: discard === 0 ? [] : out,
    damageReason: p.damageReason,
    performedBy: p.performedBy,
  });
  return true;
}
