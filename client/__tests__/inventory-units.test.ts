import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import type { OnlineOrder } from "@/lib/types/online-order";

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));

const IMEI_A = "490154203237518";
const IMEI_B = "356938035643809";
const IMEI_C = "353918052340219";

describe("individual device tracking on the till", () => {
  let db: Database;
  let register: typeof import("@/lib/db/queries/inventory-units-register");
  let state: typeof import("@/lib/db/queries/inventory-units-state");
  let stock: typeof import("@/lib/db/queries/inventory-sale-stock");
  let transfers: typeof import("@/lib/db/queries/stock-transfers");
  let returns: typeof import("@/lib/db/queries/inventory-units-returns");
  let attribution: typeof import("@/lib/db/queries/inventory-units-attribution");
  let adjustments: typeof import("@/lib/db/queries/inventory-adjustments");
  let plan: typeof import("@/lib/online-orders/sale-plan");

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    register = await import("@/lib/db/queries/inventory-units-register");
    state = await import("@/lib/db/queries/inventory-units-state");
    stock = await import("@/lib/db/queries/inventory-sale-stock");
    transfers = await import("@/lib/db/queries/stock-transfers");
    returns = await import("@/lib/db/queries/inventory-units-returns");
    attribution = await import("@/lib/db/queries/inventory-units-attribution");
    adjustments = await import("@/lib/db/queries/inventory-adjustments");
    plan = await import("@/lib/online-orders/sale-plan");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("s1");
  });

  beforeEach(() => {
    db.run(`DELETE FROM inventory_units; DELETE FROM products; DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM sales;
      DELETE FROM sale_items; DELETE FROM sale_item_batches; DELETE FROM _sync_queue; DELETE FROM stores; DELETE FROM categories; DELETE FROM stock_audits;`);
    db.run(`INSERT INTO stores (id, name) VALUES ('s1', 'Front'), ('s2', 'Back')`);
    db.run(`INSERT INTO products (id, name, selling_price, unit_tracking, store_id) VALUES ('phone', 'Phone X', 100000, 'imei', 's1')`);
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted, store_id) VALUES ('b1', 'phone', 3, 80000, 1, 0, 's1')`);
  });

  const scalar = (sql: string) => db.exec(sql)[0]?.values[0]?.[0];
  const registerThree = () => register.registerUnits({ productId: "phone", batchId: "b1", tracking: "imei", entries: [{ imei_1: IMEI_A }, { imei_1: IMEI_B }, { imei_1: IMEI_C }], registeredVia: "stock", registeredBy: "u1" });
  const verify = (ids: string[]) => {
    db.run(`UPDATE inventory_units SET identity_status = 'verified', _synced = 1 WHERE id IN (${ids.map(() => "?").join(",")})`, ids);
    db.run(`DELETE FROM _sync_queue WHERE table_name = 'inventory_units'`);
  };
  const onHand = async (id: string) => (await state.getUnitStates([id]))[0];

  it("registers devices without moving stock, and each waits for the cloud check before it can be sold", async () => {
    const ids = await registerThree();

    expect(Number(scalar("SELECT COUNT(*) FROM stock_movements"))).toBe(0);
    expect((await onHand(ids[0])).identity).toBe("pending");
    expect((await onHand(ids[0])).sellableByScan).toBe(false);
    verify(ids);
    expect(await onHand(ids[0])).toMatchObject({ identity: "verified", stock: "in_stock", sellableByPick: true });
  });

  it("refuses a device already live here, the same IMEI twice on one phone, a bad check digit unless confirmed, and more devices than stock", async () => {
    await register.registerUnits({ productId: "phone", batchId: "b1", tracking: "imei", entries: [{ imei_1: IMEI_A }], registeredVia: "stock", registeredBy: "u1" });

    const problems = await register.validateUnitEntries("b1", "imei", [
      { imei_1: IMEI_A },
      { imei_1: IMEI_B, imei_2: IMEI_B },
      { imei_1: "490154203237519" },
      { imei_1: "490154203237519", checkDigitConfirmed: true },
      { imei_1: IMEI_C },
    ]);

    expect(problems.map((p) => [p.index, p.reason])).toEqual([
      [0, "live_here"],
      [1, "same_imei_twice"],
      [2, "check_digit"],
      [2, "capacity"],
      [3, "duplicate_in_list"],
      [3, "capacity"],
      [4, "capacity"],
    ]);
  });

  it("sells exact devices: one −1 movement each with its id, and refuses a pending one, a repeat, and an unconfirmed one picked from a list", async () => {
    const ids = await registerThree();
    verify([ids[0], ids[1]]);

    await stock.recordSaleItemStock({ saleId: "sale1", productId: "phone", quantity: 2, unitPrice: 100000, costPrice: null, subtotal: 200000, cashierId: "u1", units: [{ id: ids[0], pickedBy: "scan" }, { id: ids[1], pickedBy: "list" }] });

    expect(db.exec("SELECT inventory_unit_id, quantity, unit_cost FROM stock_movements ORDER BY inventory_unit_id")[0].values).toEqual([ids[0], ids[1]].sort().map((id) => [id, -1, 80000]));
    expect(db.exec("SELECT stock_batch_id, quantity FROM sale_item_batches")[0].values).toEqual([["b1", 2]]);
    expect((await onHand(ids[0])).stock).toBe("sold");
    await expect(stock.recordSaleItemStock({ saleId: "sale2", productId: "phone", quantity: 1, unitPrice: 1, costPrice: null, subtotal: 1, cashierId: "u1", units: [{ id: ids[2], pickedBy: "scan" }] })).rejects.toThrow("waiting for the cloud check");
    await expect(stock.recordSaleItemStock({ saleId: "sale2", productId: "phone", quantity: 1, unitPrice: 1, costPrice: null, subtotal: 1, cashierId: "u1", units: [{ id: ids[0], pickedBy: "scan" }] })).rejects.toThrow("no longer in stock");

    verify([ids[2]]);
    db.run(`INSERT INTO stock_movements (id, product_id, stock_batch_id, movement_type, quantity, status, store_id, _deleted) VALUES ('short', 'phone', 'b1', 'adjustment', -1, 'needs_attribution', 's1', 0)`);
    await expect(stock.recordSaleItemStock({ saleId: "sale3", productId: "phone", quantity: 1, unitPrice: 1, costPrice: null, subtotal: 1, cashierId: "u1", units: [{ id: ids[2], pickedBy: "list" }] })).rejects.toThrow("scan it to sell");
    await stock.recordSaleItemStock({ saleId: "sale3", productId: "phone", quantity: 1, unitPrice: 1, costPrice: null, subtotal: 1, cashierId: "u1", units: [{ id: ids[2], pickedBy: "scan" }] });
    expect((await onHand(ids[2])).stock).toBe("sold");
  });

  it("transfers devices: an exit per device at the source, and a continuing row at the destination that stays verified", async () => {
    const ids = await registerThree();
    verify(ids);

    await expect(transfers.transferStock({ sourceStoreId: "s1", destStoreId: "s2", productId: "phone", quantity: 1, performedBy: "u1", initiatedByRole: "admin" })).rejects.toThrow("Pick each device");
    const result = await transfers.transferStock({ sourceStoreId: "s1", destStoreId: "s2", productId: "phone", quantity: 1, performedBy: "u1", initiatedByRole: "admin", unitIds: [ids[0]] });

    expect(db.exec(`SELECT inventory_unit_id, quantity FROM stock_movements WHERE movement_type = 'transfer_out'`)[0].values).toEqual([[ids[0], -1]]);
    const [dest] = db.exec(`SELECT id, store_id, product_id, imei_1, source_unit_id FROM inventory_units WHERE source_unit_id IS NOT NULL`)[0].values;
    expect(dest.slice(1)).toEqual(["s2", result.destProductId, IMEI_A, ids[0]]);
    expect(await onHand(String(dest[0]))).toMatchObject({ identity: "verified", stock: "in_stock" });
    expect((await onHand(ids[0])).stock).toBe("transferred");
    expect(scalar(`SELECT unit_tracking FROM products WHERE id = '${result.destProductId}'`)).toBe("imei");
  });

  it("returns a device to stock, or back in and written off when faulty, and only against its own sale", async () => {
    const ids = await registerThree();
    verify(ids);
    await stock.recordSaleItemStock({ saleId: "sale1", productId: "phone", quantity: 2, unitPrice: 1, costPrice: null, subtotal: 2, cashierId: "u1", units: [{ id: ids[0], pickedBy: "scan" }, { id: ids[1], pickedBy: "scan" }] });

    await expect(returns.recordUnitReturns({ saleId: "sale1", returnId: "r0", restockUnitIds: [ids[2]], faultyUnitIds: [], performedBy: "u1" })).rejects.toThrow();
    await returns.recordUnitReturns({ saleId: "sale1", returnId: "r1", restockUnitIds: [ids[0]], faultyUnitIds: [ids[1]], damageReason: "cracked", performedBy: "u1" });

    expect(await onHand(ids[0])).toMatchObject({ stock: "in_stock", sellableByPick: true });
    expect((await onHand(ids[1])).stock).toBe("written_off");
    expect(scalar("SELECT quantity FROM stock_batches WHERE id = 'b1'")).toBe(2);
  });

  it("the existing return dialog returns a device line only when all of its devices come back together", async () => {
    const ids = await registerThree();
    verify(ids);
    await stock.recordSaleItemStock({ saleId: "sale1", productId: "phone", quantity: 2, unitPrice: 1, costPrice: null, subtotal: 2, cashierId: "u1", units: [{ id: ids[0], pickedBy: "scan" }, { id: ids[1], pickedBy: "scan" }] });
    const line = { saleId: "sale1", productId: "phone", returnId: "r1", performedBy: "u1" };

    await expect(returns.returnSaleLineDevices({ ...line, quantity: 1, discardQuantity: 0 })).rejects.toThrow("Return every device");
    expect(await returns.returnSaleLineDevices({ ...line, quantity: 2, discardQuantity: 0 })).toBe(true);
    expect(await returns.returnSaleLineDevices({ ...line, productId: "other", quantity: 1, discardQuantity: 0 })).toBe(false);

    expect((await onHand(ids[0])).stock).toBe("in_stock");
    expect((await onHand(ids[1])).stock).toBe("in_stock");
  });

  it("a count shortfall leaves the product's devices unconfirmed until the missing ones are ticked, without moving the batch", async () => {
    const ids = await registerThree();
    verify(ids);
    await adjustments.submitStockAudit([{ productId: "phone", countedQty: 2, systemQty: 3 }], "u1");
    const [source] = db.exec(`SELECT id, status FROM stock_movements WHERE movement_type = 'adjustment'`)[0].values;
    expect(source[1]).toBe("needs_attribution");
    expect((await onHand(ids[0])).unconfirmed).toBe(true);
    const batchBefore = scalar("SELECT quantity FROM stock_batches WHERE id = 'b1'");

    expect(await attribution.attributeShortfall(String(source[0]), [ids[2]], "u1")).toEqual({ remaining: 0 });

    expect(scalar(`SELECT status FROM stock_movements WHERE id = '${source[0]}'`)).toBe("attributed");
    expect(await onHand(ids[0])).toMatchObject({ unconfirmed: false, sellableByPick: true });
    expect((await onHand(ids[2])).stock).toBe("written_off");
    expect(scalar("SELECT quantity FROM stock_batches WHERE id = 'b1'")).toBe(batchBefore);
  });

  it("a device sold twice reads so on the till, and Reassign moves one exit to the device that really left", async () => {
    const ids = await registerThree();
    verify(ids);
    await stock.recordSaleItemStock({ saleId: "sale1", productId: "phone", quantity: 1, unitPrice: 1, costPrice: null, subtotal: 1, cashierId: "u1", units: [{ id: ids[0], pickedBy: "scan" }] });
    db.run(`INSERT INTO stock_movements (id, product_id, stock_batch_id, inventory_unit_id, movement_type, quantity, reference_id, store_id, _deleted) VALUES ('other-till', 'phone', 'b1', ?, 'sale', -1, 'sale2', 's1', 0)`, [ids[0]]);
    expect((await onHand(ids[0])).stock).toBe("sold_twice");

    await attribution.reassignSale("other-till", ids[0], ids[1], "u1");

    expect((await onHand(ids[0])).stock).toBe("sold");
    expect((await onHand(ids[1])).stock).toBe("written_off");
    expect(Number(scalar("SELECT COUNT(*) FROM sales"))).toBe(0);
  });

  it("puts the exact devices and how they were picked into an online-order snapshot, and recovery refuses unknown devices", async () => {
    const ids = await registerThree();
    verify(ids);
    const order: OnlineOrder = { id: "o1", total_amount: 100000, payment_method: "in_store", order_status: "pending", created_at: new Date().toISOString(), items: [{ id: "line1", product_id: "phone", quantity: 1, unit_price: 100000, subtotal: 100000 }] };

    const snapshot = await plan.planOnlineOrderSale({ order, saleId: "sale-o1", storeId: "s1", cashierId: "u1", storeType: "electronics", unitPicks: { line1: [{ id: ids[1], pickedBy: "typed", confirmedByUserId: "m1" }] } });

    expect(snapshot.stock_movements.map((m) => [m.inventory_unit_id, m.quantity])).toEqual([[ids[1], -1]]);
    expect(snapshot.device_picks).toEqual([{ inventory_unit_id: ids[1], picked_by: "typed", confirmed_by_user_id: "m1", imei_1: IMEI_B, imei_2: null, serial_number: null }]);
    db.run(`DELETE FROM inventory_units WHERE id = ?`, [ids[1]]);
    await expect(plan.applySalePlan(snapshot)).rejects.toThrow("device records");
    expect(Number(scalar("SELECT COUNT(*) FROM sales"))).toBe(0);
  });
});
