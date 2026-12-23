import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import type { OnlineOrder } from "@/lib/types/online-order";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

const { api } = vi.hoisted(() => ({
  api: {
    completeOnlineOrder: vi.fn(),
    resumeOnlineOrderSale: vi.fn(),
    recoverOnlineOrderSale: vi.fn(),
    verifyDuplicateOnlineSale: vi.fn(),
    reportDuplicateOnlineSaleRepaired: vi.fn(() => Promise.resolve({ repaired_at: "x" })),
    getDuplicateOnlineSales: vi.fn(),
  },
}));
vi.mock("@/lib/api/client", () => ({ apiClient: api }));
vi.mock("@/lib/db/sync-engine", () => ({ sync: vi.fn(() => Promise.resolve({ success: true })), isSyncing: () => false, SYNC_IN_PROGRESS_ERROR: "x" }));

const noAnswer = () => Object.assign(new Error("Network Error"), {});
const refused = (status: number, code: string) => Object.assign(new Error(code), { status, code, details: { code, message: code } });

describe("server-first fulfilment on the till", () => {
  let db: Database;
  let plan: typeof import("@/lib/online-orders/sale-plan");
  let fulfilment: typeof import("@/lib/online-orders/fulfilment");
  let recovery: typeof import("@/lib/online-orders/recovery");
  let repair: typeof import("@/lib/online-orders/phantom-repair");

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    plan = await import("@/lib/online-orders/sale-plan");
    fulfilment = await import("@/lib/online-orders/fulfilment");
    recovery = await import("@/lib/online-orders/recovery");
    repair = await import("@/lib/online-orders/phantom-repair");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store1");
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    db.run(`DELETE FROM sales; DELETE FROM sale_items; DELETE FROM stock_batches; DELETE FROM stock_movements;
      DELETE FROM sale_item_batches; DELETE FROM sale_services; DELETE FROM products; DELETE FROM _sync_queue;`);
    db.run(`INSERT INTO products (id, name, selling_price) VALUES ('p1', 'Paracetamol', 500)`);
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted, store_id) VALUES ('b1', 'p1', 10, 200, 1, 0, 'store1')`);
  });

  const scalar = (sql: string) => db.exec(sql)[0]?.values[0]?.[0];
  const sales = () => Number(scalar("SELECT COUNT(*) FROM sales WHERE _deleted = 0"));
  const order: OnlineOrder = {
    id: "o1", customer_name: "Jane", total_amount: 1000, payment_method: "in_store", order_status: "pending",
    created_at: new Date().toISOString(), items: [{ id: "i1", product_id: "p1", quantity: 2, unit_price: 500, subtotal: 1000 }],
  };
  const snapshotFor = () => plan.planOnlineOrderSale({ order, saleId: "sale-1", storeId: "store1", cashierId: "u1", storeType: "pharmacy" });

  it("writes nothing locally until the server answers 200, then writes the server's snapshot", async () => {
    const snapshot = await snapshotFor();
    let salesWhileWaiting = -1;
    api.completeOnlineOrder.mockImplementation(() => {
      salesWhileWaiting = sales();
      return Promise.resolve({ snapshot, replayed: false, order });
    });

    const outcome = await fulfilment.completeAndApply("store1", "o1", "T1", snapshot);

    expect(outcome).toEqual({ kind: "recorded", replayed: false });
    expect(salesWhileWaiting).toBe(0);
    expect(scalar("SELECT id FROM sales")).toBe("sale-1");
    expect(scalar("SELECT quantity FROM stock_batches WHERE id = 'b1'")).toBe(8);
    expect(fulfilment.readPendingComplete("store1")).toBeNull();
  });

  it("a 409 writes nothing and forgets the attempt", async () => {
    api.completeOnlineOrder.mockRejectedValue(refused(409, "claim_lost"));

    const outcome = await fulfilment.completeAndApply("store1", "o1", "T1", await snapshotFor());

    expect(outcome.kind).toBe("refused");
    expect(sales()).toBe(0);
    expect(fulfilment.readPendingComplete("store1")).toBeNull();
  });

  it("an unanswered complete stays a pending question and the retry reuses the same token", async () => {
    const snapshot = await snapshotFor();
    api.completeOnlineOrder.mockRejectedValueOnce(noAnswer()).mockRejectedValueOnce(refused(504, "gateway"));

    expect((await fulfilment.completeAndApply("store1", "o1", "T1", snapshot)).kind).toBe("unknown");
    expect((await fulfilment.resolvePendingComplete("store1"))?.kind).toBe("unknown");
    expect(sales()).toBe(0);

    api.completeOnlineOrder.mockResolvedValueOnce({ snapshot, replayed: true, order });
    expect(await fulfilment.resolvePendingComplete("store1")).toEqual({ kind: "recorded", replayed: true });
    expect(api.completeOnlineOrder.mock.calls.map((c) => c[1])).toEqual(["T1", "T1", "T1"]);
    expect(sales()).toBe(1);
    expect(await fulfilment.resolvePendingComplete("store1")).toBeNull();
  });

  it("the original till resumes only its own confirmed fulfilments that have no local sale", async () => {
    const snapshot = await snapshotFor();
    localStorage.setItem("drx_device_id", "DRX-MINE");
    const { getDeviceId } = await import("@/lib/utils/device-id");
    const mine = getDeviceId();
    api.resumeOnlineOrderSale.mockResolvedValue({ snapshot });
    const awaiting = [
      { ...order, order_status: "fulfilled", sale_state: "orphaned" as const, has_snapshot: true, fulfilled_device_id: "DRX-OTHER", fulfilment_sale_id: "x" },
      { ...order, id: "o-legacy", order_status: "fulfilled", sale_state: "orphaned" as const, has_snapshot: false, fulfilled_device_id: mine },
      { ...order, order_status: "fulfilled", sale_state: "awaiting" as const, has_snapshot: true, fulfilled_device_id: mine, fulfilment_sale_id: "sale-1" },
    ];

    expect(await recovery.resumeOwnFulfilments(awaiting, "store1")).toBe(1);
    expect(await recovery.resumeOwnFulfilments(awaiting, "store1")).toBe(0);
    expect(api.resumeOnlineOrderSale).toHaveBeenCalledTimes(1);
    expect(sales()).toBe(1);
  });

  it("phantom repair removes the refused sale and every child in one go, restoring stock and the queue", async () => {
    const snapshot = await snapshotFor();
    await plan.applySalePlan(snapshot);
    expect(scalar("SELECT quantity FROM stock_batches WHERE id = 'b1'")).toBe(8);
    api.verifyDuplicateOnlineSale.mockResolvedValue({ sale_id: "sale-1", online_order_id: "o1", refused_ids: {} });

    const outcome = await repair.repairPhantomSale("sale-1", "store1");

    expect(outcome).toMatchObject({ ok: true, rowCounts: { sales: 1, sale_items: 1, sale_item_batches: 1, stock_movements: 1, sale_services: 0 } });
    expect(sales()).toBe(0);
    expect(Number(scalar("SELECT COUNT(*) FROM stock_movements WHERE _deleted = 0"))).toBe(0);
    expect(scalar("SELECT quantity FROM stock_batches WHERE id = 'b1'")).toBe(10);
    const queued = db.exec(`SELECT table_name FROM _sync_queue WHERE table_name IN ('sales','sale_items','sale_item_batches','stock_movements') OR (table_name = 'stock_batches' AND record_id = 'b1')`);
    expect(queued[0]?.values ?? []).toEqual([]);
    expect(api.reportDuplicateOnlineSaleRepaired).toHaveBeenCalledWith("sale-1", expect.objectContaining({ sales: 1 }), "store1");
  });

  it("phantom repair purges nothing when the server says the sale is real, or the till is offline", async () => {
    await plan.applySalePlan(await snapshotFor());
    api.verifyDuplicateOnlineSale.mockRejectedValue(refused(409, "sale_is_real"));

    expect((await repair.repairPhantomSale("sale-1", "store1")).ok).toBe(false);
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    expect((await repair.repairPhantomSale("sale-1", "store1")).ok).toBe(false);

    expect(sales()).toBe(1);
    expect(scalar("SELECT quantity FROM stock_batches WHERE id = 'b1'")).toBe(8);
  });
});
