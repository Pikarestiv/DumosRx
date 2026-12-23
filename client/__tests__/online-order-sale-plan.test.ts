import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import type { OnlineOrder } from "@/lib/types/online-order";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("online-order sale plan and apply", () => {
  let db: Database;
  let plan: typeof import("@/lib/online-orders/sale-plan");
  let stock: typeof import("@/lib/db/queries/inventory-sale-stock");
  let gaps: typeof import("@/lib/online-orders/stock-gaps");

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    plan = await import("@/lib/online-orders/sale-plan");
    stock = await import("@/lib/db/queries/inventory-sale-stock");
    gaps = await import("@/lib/online-orders/stock-gaps");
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
    db.run(`DELETE FROM sales; DELETE FROM sale_items; DELETE FROM stock_batches; DELETE FROM stock_movements;
      DELETE FROM sale_item_batches; DELETE FROM sale_services; DELETE FROM products; DELETE FROM _sync_queue; DELETE FROM stores;`);
  });

  const scalar = (sql: string) => db.exec(sql)[0]?.values[0]?.[0];
  const rowCounts = () => ["sales", "sale_items", "sale_item_batches", "stock_movements", "sale_services"].map((t) => Number(scalar(`SELECT COUNT(*) FROM ${t}`)));

  function seedProductWithBatch(productId: string, costPrice: number, quantity: number, batchId = `batch-${productId}`, expiry: string | null = null) {
    db.run(`INSERT OR IGNORE INTO products (id, name, selling_price) VALUES (?, 'Test Product', 1000)`, [productId]);
    db.run(
      `INSERT INTO stock_batches (id, product_id, quantity, cost_price, expiry_date, is_active, _deleted, store_id) VALUES (?, ?, ?, ?, ?, 1, 0, 'store1')`,
      [batchId, productId, quantity, costPrice, expiry],
    );
  }

  const order: OnlineOrder = {
    id: "order-1",
    customer_name: "Jane Doe",
    total_amount: 5000,
    payment_method: "cash",
    order_status: "pending",
    created_at: new Date().toISOString(),
    items: [{ id: "oi1", product_id: "p1", quantity: 2, unit_price: 2500, subtotal: 5000 }],
  };

  const planFor = (o: OnlineOrder, extra: Partial<Parameters<typeof import("@/lib/online-orders/sale-plan").planOnlineOrderSale>[0]> = {}) =>
    plan.planOnlineOrderSale({ order: o, saleId: `sale-${o.id}`, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy", ...extra });

  it("planning writes nothing at all, not even a sync-queue row", async () => {
    seedProductWithBatch("p1", 500, 10);

    const snapshot = await planFor(order);

    expect(rowCounts()).toEqual([0, 0, 0, 0, 0]);
    expect(Number(scalar("SELECT COUNT(*) FROM _sync_queue"))).toBe(0);
    expect(snapshot.sale).toMatchObject({ id: "sale-order-1", transaction_number: "ONL-order-1", store_id: "store1", user_id: "cashier1", notes: "Online order - Jane Doe" });
    expect(snapshot.stock_movements).toHaveLength(1);
  });

  it("applying writes exactly the planned rows with their ids and deducts stock once", async () => {
    seedProductWithBatch("p1", 500, 10);
    const snapshot = await planFor(order);

    expect(await plan.applySalePlan(snapshot)).toBe("applied");
    expect(await plan.applySalePlan(snapshot)).toBe("already_recorded");

    expect(scalar("SELECT id FROM sale_items")).toBe(snapshot.sale_items[0].id);
    expect(scalar("SELECT id FROM stock_movements")).toBe(snapshot.stock_movements[0].id);
    expect(scalar("SELECT quantity FROM stock_batches WHERE id = 'batch-p1'")).toBe(8);
    expect(rowCounts()).toEqual([1, 1, 1, 1, 0]);
  });

  it("recovery on another database applies the original values after prices, cost, settings and batch order changed", async () => {
    seedProductWithBatch("p1", 500, 10, "b-old", "2030-01-01");
    seedProductWithBatch("p1", 900, 10, "b-new", "2031-01-01");
    const snapshot = await planFor(order, { recordShortfallAsOwed: false });
    const dump = () => db.exec(`SELECT s.id, s.total_amount, si.id, si.unit_price, si.cost_price, sm.id, sm.stock_batch_id, sm.quantity, sm.unit_cost
      FROM sales s JOIN sale_items si ON si.sale_id = s.id JOIN stock_movements sm ON sm.reference_id = s.id`)[0].values;
    await plan.applySalePlan(snapshot);
    const original = dump();

    db.run(`DELETE FROM sales; DELETE FROM sale_items; DELETE FROM stock_movements; DELETE FROM sale_item_batches;`);
    db.run(`UPDATE products SET selling_price = 99999, default_cost_price = 1`);
    db.run(`UPDATE stock_batches SET cost_price = 1, expiry_date = CASE id WHEN 'b-old' THEN '2035-01-01' ELSE '2029-06-01' END`);
    db.run(`INSERT INTO stores (id, name, allow_sale_without_stock) VALUES ('store1', 'Front', 1)`);
    await plan.applySalePlan(snapshot);

    expect(dump()).toEqual(original);
    expect(original[0][6]).toBe("b-old");
  });

  it("refuses to apply when a named batch has not reached this till, writing nothing", async () => {
    seedProductWithBatch("p1", 500, 10);
    const snapshot = await planFor(order);
    db.run("DELETE FROM stock_batches");

    await expect(plan.applySalePlan(snapshot)).rejects.toThrow("This till hasn't received the stock records yet. Sync and try again.");
    expect(rowCounts()).toEqual([0, 0, 0, 0, 0]);
  });

  it("leaves no partial write when a row fails mid-apply", async () => {
    seedProductWithBatch("p1", 500, 10);
    const snapshot = await planFor({ ...order, items: [order.items[0], { id: "oi2", product_id: "p1", quantity: 1, unit_price: 100, subtotal: 100 }] });
    snapshot.sale_items[1].total_price = null;

    await expect(plan.applySalePlan(snapshot)).rejects.toThrow();
    expect(rowCounts()).toEqual([0, 0, 0, 0, 0]);
    expect(scalar("SELECT quantity FROM stock_batches WHERE id = 'batch-p1'")).toBe(10);
  });

  it("produces the same rows as the POS writer for the same lines, including across lines sharing a batch", async () => {
    const lines = [
      { productId: "p1", quantity: 3, unitPrice: 100, subtotal: 300 },
      { productId: "p1", quantity: 3, unitPrice: 100, subtotal: 300 },
      { productId: "p1", quantity: 2, unitPrice: 100, subtotal: 200 },
    ];
    const normalise = (rows: unknown[][]) => rows.map((r) => r.map((v) => (typeof v === "string" && /^[0-9a-f-]{36}$/.test(v) ? "<id>" : v)));
    const capture = () => [
      normalise(db.exec("SELECT product_id, stock_batch_id, quantity, unit_price, cost_price, total_price, discount_amount FROM sale_items ORDER BY rowid")[0].values),
      normalise(db.exec("SELECT stock_batch_id, quantity FROM sale_item_batches ORDER BY rowid")[0].values),
      normalise(db.exec("SELECT stock_batch_id, movement_type, quantity, unit_cost, total_cost, reference_type, reason FROM stock_movements ORDER BY rowid")[0].values),
      db.exec("SELECT id, quantity FROM stock_batches ORDER BY id")[0].values,
    ];
    const seed = () => {
      seedProductWithBatch("p1", 300, 4, "b-a", "2030-01-01");
      seedProductWithBatch("p1", 400, 5, "b-b", "2031-01-01");
    };

    seed();
    for (const l of lines) await stock.recordSaleItemStock({ saleId: "s", costPrice: 350, cashierId: "c", ...l });
    const combined = capture();

    db.run(`DELETE FROM sale_items; DELETE FROM sale_item_batches; DELETE FROM stock_movements; DELETE FROM stock_batches;`);
    seed();
    const ctx = stock.newSaleStockPlanContext();
    const planned = [];
    for (const l of lines) planned.push(...(await stock.planSaleItemStock({ saleId: "s", costPrice: 350, cashierId: "c", ...l }, ctx)).rows);
    await stock.applySaleRows(planned);

    expect(capture()).toEqual(combined);
  });

  it("carries every column of the sale tables, so recovery never defaults one", async () => {
    seedProductWithBatch("p1", 500, 10);
    const snapshot = await planFor({ ...order, service_items: [{ id: "os1", service_id: "svc", quantity: 1, unit_price: 0, subtotal: 0 }] });
    const bookkeeping = new Set(["updated_at", "deleted_at", "_version", "_synced", "_synced_at", "_deleted", "inventory_unit_id"]);
    const columns = (table: string) => (db.exec(`PRAGMA table_info(${table})`)[0].values.map((c) => String(c[1]))).filter((c) => !bookkeeping.has(c));

    const missing = (["sale_items", "sale_item_batches", "stock_movements", "sale_services"] as const).flatMap((t) =>
      columns(t).filter((c) => !(c in snapshot[t][0])).map((c) => `${t}.${c}`),
    );
    missing.push(...columns("sales").filter((c) => !(c in snapshot.sale)).map((c) => `sales.${c}`));

    expect(missing).toEqual([]);
  });

  it("records booked services without touching stock", async () => {
    seedProductWithBatch("p1", 500, 10);
    const snapshot = await planFor({ ...order, total_amount: 30000, service_items: [{ id: "os1", service_id: "svc1", quantity: 1, unit_price: "25000.00" as unknown as number, subtotal: "25000.00" as unknown as number, service: { name: "Scaling" } }] });
    await plan.applySalePlan(snapshot);

    expect(db.exec("SELECT service_id, service_name, quantity, total_price, typeof(unit_price) FROM sale_services")[0].values).toEqual([["svc1", "Scaling", 1, 25000, "real"]]);
    expect(scalar("SELECT quantity FROM stock_batches WHERE id = 'batch-p1'")).toBe(8);
  });

  it("an expired-only product still writes its movement and is reported as a stock gap first", async () => {
    seedProductWithBatch("p1", 500, 10, "batch-p1", new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));

    expect(await gaps.findOnlineOrderStockGaps(order)).toMatchObject([{ productId: "p1", requested: 2, available: 0 }]);
    await plan.applySalePlan(await planFor(order));

    expect(db.exec("SELECT quantity, stock_batch_id FROM stock_movements")[0].values).toEqual([[-2, "batch-p1"]]);
  });

  it("books an oversell as owed when the store sells past stock, at the last purchase cost", async () => {
    seedProductWithBatch("p1", 700, 0);
    await plan.applySalePlan(await planFor(order, { recordShortfallAsOwed: true }));

    expect(db.exec("SELECT quantity FROM stock_movements WHERE reference_type = 'backorder'")[0].values).toEqual([[2]]);
    expect(scalar("SELECT cost_price FROM sale_items")).toBe(700);
  });

  it("creates the fallback batch inside the plan when the product has none, and applies it with the sale", async () => {
    db.run(`INSERT INTO products (id, name, selling_price, store_id) VALUES ('p1', 'No stock', 1000, 'store1')`);
    const snapshot = await planFor(order);
    expect(Number(scalar("SELECT COUNT(*) FROM stock_batches"))).toBe(0);
    expect(snapshot.stock_batches).toHaveLength(1);

    await plan.applySalePlan(snapshot);
    expect(scalar("SELECT id FROM stock_batches")).toBe(snapshot.stock_batches[0].id);
    expect(scalar("SELECT stock_batch_id FROM stock_movements")).toBe(snapshot.stock_batches[0].id);
  });

  it("maps add-on parent lines onto the planned sale_items, parents first", async () => {
    db.run(`INSERT INTO products (id, name, selling_price, track_stock) VALUES ('pizza', 'Chicken Pizza', 7000, 0), ('cheese', 'Extra Cheese', 500, 0)`);
    const snapshot = await planFor({
      ...order,
      total_amount: 8000,
      items: [
        { id: "oi-c1", product_id: "cheese", quantity: 2, unit_price: 500, subtotal: 1000, parent_line_id: "oi-p1", product: { name: "Extra Cheese" } },
        { id: "oi-p1", product_id: "pizza", quantity: 1, unit_price: 7000, subtotal: 7000, parent_line_id: null, product: { name: "Chicken Pizza" } },
      ],
    }, { storeType: "restaurant" });

    expect(snapshot.sale_items.map((r) => r.product_id)).toEqual(["pizza", "cheese"]);
    expect(snapshot.sale_items[1].parent_line_id).toBe(snapshot.sale_items[0].id);
  });
});
