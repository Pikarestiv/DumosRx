import { query } from "@/lib/db/core";
import { roundMoney } from "@/lib/utils/pos-calculations";
import { getUnitStates, type UnitState } from "./inventory-units-state";
import type { SaleRowTable, SaleStockPlanContext } from "./inventory-sale-stock";

export type UnitPickedBy = "scan" | "typed" | "list";

export interface SaleUnitPick {
  id: string;
  pickedBy: UnitPickedBy;
  label?: string;
}

export class UnitNotSellableError extends Error {
  constructor(public readonly unitId: string, public readonly label: string, reason: string) {
    super(`${label} ${reason}`);
    this.name = "UnitNotSellableError";
  }
}

export class UnitRequiredError extends Error {
  constructor(public readonly productName: string) {
    super(`Pick the device for ${productName} before taking payment.`);
    this.name = "UnitRequiredError";
  }
}

interface UnitLineParams {
  saleId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  listPrice?: number | null;
  subtotal: number;
  cashierId: string | null;
  productName?: string | null;
  parentLineId?: string | null;
  units: SaleUnitPick[];
}

const label = (u: { imei_1: string | null; serial_number: string | null }) => (u.imei_1 ? `IMEI ${u.imei_1}` : `S/N ${u.serial_number ?? "?"}`);

// Skips FEFO: each device leaves its own batch with one 'sale' −1 movement carrying its id (device-tracking design 6.3 step 5).
export async function planUnitLineRows(
  p: UnitLineParams,
  ctx: SaleStockPlanContext,
  push: (table: SaleRowTable, row: Record<string, unknown>) => string,
): Promise<string> {
  const ids = p.units.map((u) => u.id);
  if (new Set(ids).size !== ids.length || ids.length !== p.quantity) {
    throw new Error("Pick one device for each unit on this line.");
  }
  const states = new Map((await getUnitStates(ids)).map((s) => [s.id, s]));
  const chosen: UnitState[] = [];
  for (const pick of p.units) {
    const state = states.get(pick.id);
    if (!state || state.product_id !== p.productId) throw new UnitNotSellableError(pick.id, "This device", "is not this product.");
    const sellable = pick.pickedBy === "scan" ? state.sellableByScan : state.sellableByPick;
    if (!sellable || ctx.consumed.has(`unit:${pick.id}`)) {
      const why = state.identity === "pending" ? "is waiting for the cloud check." : state.identity === "conflict" ? "is under review." : state.unconfirmed && state.live ? "was not confirmed at the last count; scan it to sell." : "is no longer in stock.";
      throw new UnitNotSellableError(pick.id, label(state), why);
    }
    chosen.push(state);
  }

  const batchIds = [...new Set(chosen.map((u) => u.stock_batch_id ?? ""))].filter(Boolean);
  const costRows = batchIds.length
    ? await query<{ id: string; cost_price: number | null }>(`SELECT id, cost_price FROM stock_batches WHERE id IN (${batchIds.map(() => "?").join(", ")})`, batchIds)
    : [];
  const batchCost = new Map(costRows.map((r) => [r.id, Number(r.cost_price ?? 0)]));
  const perBatch = new Map<string, number>();
  for (const unit of chosen) {
    const batchId = unit.stock_batch_id ?? "";
    perBatch.set(batchId, (perBatch.get(batchId) ?? 0) + 1);
  }
  const totalCost = chosen.reduce((sum, u) => sum + (batchCost.get(u.stock_batch_id ?? "") ?? 0), 0);

  const saleItemId = push("sale_items", {
    sale_id: p.saleId,
    product_id: p.productId,
    parent_line_id: p.parentLineId ?? null,
    product_name: p.productName ?? null,
    stock_batch_id: chosen[0].stock_batch_id,
    quantity: p.quantity,
    unit_price: p.unitPrice,
    list_price: p.listPrice ?? null,
    cost_price: roundMoney(totalCost / p.quantity),
    discount_amount: 0,
    total_price: p.subtotal,
  });
  for (const [batchId, count] of perBatch) {
    if (batchId) push("sale_item_batches", { sale_item_id: saleItemId, stock_batch_id: batchId, quantity: count });
    ctx.consumed.set(batchId, (ctx.consumed.get(batchId) ?? 0) + count);
  }
  const movementDate = new Date().toISOString();
  for (const unit of chosen) {
    const cost = batchCost.get(unit.stock_batch_id ?? "") ?? 0;
    ctx.consumed.set(`unit:${unit.id}`, 1);
    push("stock_movements", {
      product_id: p.productId,
      stock_batch_id: unit.stock_batch_id,
      inventory_unit_id: unit.id,
      movement_type: "sale",
      quantity: -1,
      unit_cost: cost,
      total_cost: cost,
      reference_id: p.saleId,
      reference_type: "sale",
      reason: "Customer sale",
      performed_by: p.cashierId,
      movement_date: movementDate,
      status: null,
    });
  }
  return saleItemId;
}
