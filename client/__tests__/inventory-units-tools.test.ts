import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({ get: vi.fn(() => Promise.resolve(undefined)), set: vi.fn(() => Promise.resolve(undefined)) }));
const { api } = vi.hoisted(() => ({ api: { lookupUnitAtOtherBranches: vi.fn() } }));
vi.mock("@/lib/api/client", () => ({ apiClient: api }));

const IMEI_A = "490154203237518";
const IMEI_B = "356938035643809";

describe("device tools on the till", () => {
  let db: Database;
  let register: typeof import("@/lib/db/queries/inventory-units-register");
  let identify: typeof import("@/lib/db/queries/inventory-units-identify");
  let state: typeof import("@/lib/db/queries/inventory-units-state");
  let timeline: typeof import("@/lib/db/queries/inventory-units-timeline");
  let stock: typeof import("@/lib/db/queries/inventory-sale-stock");
  let transfers: typeof import("@/lib/db/queries/stock-transfers");
  let devices: typeof import("@/lib/db/queries/sale-line-devices");
  let lookup: typeof import("@/lib/units/branch-lookup");
  let pending: typeof import("@/lib/store/use-pending-devices");

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    register = await import("@/lib/db/queries/inventory-units-register");
    identify = await import("@/lib/db/queries/inventory-units-identify");
    state = await import("@/lib/db/queries/inventory-units-state");
    timeline = await import("@/lib/db/queries/inventory-units-timeline");
    stock = await import("@/lib/db/queries/inventory-sale-stock");
    transfers = await import("@/lib/db/queries/stock-transfers");
    devices = await import("@/lib/db/queries/sale-line-devices");
    lookup = await import("@/lib/units/branch-lookup");
    pending = await import("@/lib/store/use-pending-devices");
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
    vi.clearAllMocks();
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    db.run(`DELETE FROM inventory_units; DELETE FROM products; DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM sale_items;
      DELETE FROM sale_item_batches; DELETE FROM _sync_queue; DELETE FROM stores; DELETE FROM categories;`);
    db.run(`INSERT INTO stores (id, name) VALUES ('s1', 'Front'), ('s2', 'Back')`);
    db.run(`INSERT INTO products (id, name, selling_price, unit_tracking, store_id) VALUES ('phone', 'Phone X', 100000, 'imei', 's1')`);
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted, store_id, created_at) VALUES ('b1', 'phone', 1, 80000, 1, 0, 's1', '2026-01-01'), ('b2', 'phone', 1, 90000, 1, 0, 's1', '2026-02-01')`);
  });

  const verify = () => {
    db.run(`UPDATE inventory_units SET identity_status = 'verified', _synced = 1`);
    db.run(`DELETE FROM _sync_queue WHERE table_name = 'inventory_units'`);
  };

  it("identifies an unknown device mid-sale on the oldest batch with room, pending until checked, and refuses once stock is all named", async () => {
    await register.registerUnits({ productId: "phone", batchId: "b1", tracking: "imei", entries: [{ imei_1: IMEI_A }], registeredVia: "stock", registeredBy: "u1" });

    const id = await identify.identifyDeviceForSale({ productId: "phone", tracking: "imei", raw: IMEI_B, storeId: "s1", cashierId: "c1" });

    const [unit] = await state.getUnitStates([id]);
    expect([unit.stock_batch_id, unit.identity]).toEqual(["b2", "pending"]);
    expect(db.exec(`SELECT registered_via FROM inventory_units WHERE id = '${id}'`)[0].values[0][0]).toBe("pos");
    await expect(identify.identifyDeviceForSale({ productId: "phone", tracking: "imei", raw: "353918052340219", storeId: "s1", cashierId: "c1" })).rejects.toThrow("already has a device registered");
  });

  it("folds accents and case in serials the way the cloud's collation does", async () => {
    const { normaliseSerial } = await import("@/lib/units/identifier-normalise");
    expect(normaliseSerial("sn-é 01")).toBe("SN-E01");
    expect(normaliseSerial("  ")).toBeNull();
  });

  it("only lets Pay through once no device in the cart is waiting for the cloud", () => {
    const proceed = vi.fn();
    pending.usePendingDevices.getState().setLabels([`IMEI ${IMEI_B}`]);
    pending.guardPendingDevices(proceed);
    expect(proceed).not.toHaveBeenCalled();

    pending.usePendingDevices.getState().setLabels([]);
    pending.guardPendingDevices(proceed);
    expect(proceed).toHaveBeenCalledTimes(1);
  });

  it("shows a device's history across a transfer, and names its devices on the sale line for receipts and returns", async () => {
    const [id] = await register.registerUnits({ productId: "phone", batchId: "b1", tracking: "imei", entries: [{ imei_1: IMEI_A }], registeredVia: "stock", registeredBy: "u1" });
    verify();
    await transfers.transferStock({ sourceStoreId: "s1", destStoreId: "s2", productId: "phone", quantity: 1, performedBy: "u1", initiatedByRole: "admin", unitIds: [id] });
    const [destId] = db.exec(`SELECT id FROM inventory_units WHERE source_unit_id = '${id}'`)[0].values[0] as string[];

    const events = await timeline.getUnitTimeline(destId);
    expect(events.map((e) => e.kind)).toEqual(["registered", "movement", "transferred_in"]);
    expect(events[1].label).toContain("Transferred out");

    db.run(`DELETE FROM inventory_units WHERE source_unit_id IS NOT NULL`);
    db.run(`DELETE FROM stock_movements`);
    await stock.recordSaleItemStock({ saleId: "sale1", productId: "phone", quantity: 1, unitPrice: 1, costPrice: null, subtotal: 1, cashierId: "u1", units: [{ id, pickedBy: "scan" }] });
    const [line] = await devices.attachDeviceIdentifiers([{ product_id: "phone" } as { product_id: string; device_identifiers?: string | null; devices?: { id: string; label: string; out: boolean }[] }], "sale1");
    expect(line.device_identifiers).toBe(`IMEI ${IMEI_A}`);
    expect(line.devices).toEqual([{ id, label: `IMEI ${IMEI_A}`, out: true }]);
  });

  it("removes a registration only while the device has no history", async () => {
    const [fresh, sold] = await register.registerUnits({ productId: "phone", batchId: "b1", tracking: "imei", entries: [{ imei_1: IMEI_A }], registeredVia: "stock", registeredBy: "u1" })
      .then(async (a) => [...a, ...(await register.registerUnits({ productId: "phone", batchId: "b2", tracking: "imei", entries: [{ imei_1: IMEI_B }], registeredVia: "stock", registeredBy: "u1" }))]);
    db.run(`INSERT INTO stock_movements (id, product_id, stock_batch_id, inventory_unit_id, movement_type, quantity, _deleted) VALUES ('m1', 'phone', 'b2', ?, 'sale', -1, 0)`, [sold]);

    await timeline.removeUnitRegistration(fresh);
    await expect(timeline.removeUnitRegistration(sold)).rejects.toThrow("can't be removed");
    expect(db.exec(`SELECT id, _deleted FROM inventory_units ORDER BY _deleted`)[0].values).toEqual([[sold, 0], [fresh, 1]]);
  });

  it("blocks registering a number in stock at another branch, and skips the check when offline or slow", async () => {
    api.lookupUnitAtOtherBranches.mockResolvedValueOnce({ units: [{ store_name: "Back" }] }).mockRejectedValueOnce(new Error("timeout"));

    expect(await lookup.findAtOtherBranches([{ imei_1: IMEI_A }, { imei_1: IMEI_B }])).toEqual({ matches: [{ index: 0, storeName: "Back" }], skipped: true });
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    expect(await lookup.findAtOtherBranches([{ imei_1: IMEI_A }])).toEqual({ matches: [], skipped: true });
    expect(api.lookupUnitAtOtherBranches).toHaveBeenCalledTimes(2);
  });

  it("refuses at the POS a device the last online-order poll shows as being packed, and stops once the claim is gone", async () => {
    const { renderHook } = await import("@testing-library/react");
    const { queryClient } = await import("@/lib/query-client");
    const { queryKeys } = await import("@/lib/query-keys");
    const { usePOSDeviceScan } = await import("@/lib/hooks/use-pos-device-scan");
    const [id] = await register.registerUnits({ productId: "phone", batchId: "b1", tracking: "imei", entries: [{ imei_1: IMEI_A }], registeredVia: "stock", registeredBy: "u1" });
    verify();
    const key = queryKeys.onlineOrders.pending("s1").queryKey;
    queryClient.setQueryData(key, { orders: [{ id: "abcd1234-0000", claim_live: true, claimed_by_name: "Ada", claimed_device_label: "Front till", allocated_unit_ids: [id], order_status: "pending", items: [] }] });
    const addToCart = vi.fn();
    const product = { id: "phone", name: "Phone X", unit_tracking: "imei" } as never;
    const { result } = renderHook(() => usePOSDeviceScan({ products: [product], cart: [], addToCart }));

    expect(await result.current(IMEI_A)).toBe(true);
    expect(addToCart).not.toHaveBeenCalled();

    queryClient.setQueryData(key, { orders: [] });
    expect(await result.current(IMEI_A)).toBe(true);
    expect(addToCart).toHaveBeenCalledTimes(1);
    queryClient.removeQueries({ queryKey: key });
  });
});
