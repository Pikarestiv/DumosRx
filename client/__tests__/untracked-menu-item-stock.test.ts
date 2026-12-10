import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import React, { type ReactNode } from "react";
import type { OnlineOrder } from "@/lib/types/online-order";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: { fulfillOnlineOrder: vi.fn(() => Promise.resolve(undefined)) },
}));

describe("untracked menu items and stock", () => {
  let db: Database;
  let stock: typeof import("@/lib/db/queries/inventory-sale-stock");
  let returns: typeof import("@/lib/db/queries/returns");
  let fulfilment: typeof import("@/lib/hooks/use-fulfill-online-order-mutation");

  const count = (table: string) => Number(db.exec(`SELECT COUNT(*) FROM ${table}`)[0].values[0][0]);

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    stock = await import("@/lib/db/queries/inventory-sale-stock");
    returns = await import("@/lib/db/queries/returns");
    fulfilment = await import("@/lib/hooks/use-fulfill-online-order-mutation");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId(null);
  });

  beforeEach(() => {
    db.run(
      `DELETE FROM products; DELETE FROM sales; DELETE FROM sale_items; DELETE FROM sale_item_batches;
       DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM returns; DELETE FROM _sync_queue;`,
    );
    db.run(`INSERT INTO products (id, name, selling_price, track_stock) VALUES ('pizza', 'chicken pizza', 4500, 0)`);
    db.run(`INSERT INTO products (id, name, selling_price) VALUES ('para', 'paracetamol', 100)`);
  });

  const sell = (productId: string, overrides: Record<string, unknown> = {}) =>
    stock.recordSaleItemStock({
      saleId: "sale1",
      productId,
      quantity: 3,
      unitPrice: 4500,
      costPrice: null,
      subtotal: 13500,
      cashierId: "cashier1",
      ...overrides,
    });

  it("selling an untracked item at zero stock writes one line and no stock", async () => {
    await sell("pizza", { recordShortfallAsOwed: true });

    expect(db.exec("SELECT stock_batch_id, quantity, cost_price FROM sale_items")[0].values).toEqual([[null, 3, null]]);
    expect(count("stock_batches")).toBe(0);
    expect(count("stock_movements")).toBe(0);
    expect(count("sale_item_batches")).toBe(0);
  });

  it("keeps explicit zero cost distinct from null and preserves positive estimated cost on untracked lines", async () => {
    await sell("pizza", { saleId: "sale-zero", costPrice: 0 });
    await sell("pizza", { saleId: "sale-est", costPrice: 1500 });
    await sell("pizza", { saleId: "sale-null", costPrice: null });

    expect(
      db.exec("SELECT sale_id, cost_price FROM sale_items ORDER BY sale_id ASC")[0].values,
    ).toEqual([
      ["sale-est", 1500],
      ["sale-null", null],
      ["sale-zero", 0],
    ]);
  });

  it("tracked item ignores dormant default_cost_price and keeps batch costing authoritative", async () => {
    db.run("UPDATE products SET default_cost_price = 9999 WHERE id = 'para'");
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted) VALUES ('b1', 'para', 10, 60, 1, 0)`);

    await sell("para", { costPrice: 60 });

    expect(db.exec("SELECT cost_price FROM sale_items")[0].values).toEqual([[60]]);
    expect(db.exec("SELECT quantity FROM stock_batches WHERE id = 'b1'")[0].values[0][0]).toBe(7);
  });

  it("a tracked item still deducts", async () => {
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted) VALUES ('b1', 'para', 10, 60, 1, 0)`);

    await sell("para", { costPrice: 60 });

    expect(db.exec("SELECT quantity FROM stock_batches WHERE id = 'b1'")[0].values[0][0]).toBe(7);
    expect(count("stock_movements")).toBe(1);
  });

  it("an explicitly tracked item deducts like a NULL one", async () => {
    db.run("UPDATE products SET track_stock = 1 WHERE id = 'para'");
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted) VALUES ('b1', 'para', 10, 60, 1, 0)`);

    await sell("para", { costPrice: 60 });

    expect(db.exec("SELECT quantity FROM stock_batches WHERE id = 'b1'")[0].values[0][0]).toBe(7);
  });

  it("a spot-sourced pharmacy line without a cost still records cost 0, not NULL", async () => {
    await sell("para", { isSpotSourced: true, costPrice: 0 });

    expect(db.exec("SELECT cost_price FROM sale_items")[0].values).toEqual([[0]]);
  });

  it("returning an untracked item restocks nothing, kept or discarded", async () => {
    const saleItemId = await sell("pizza");
    const base = { saleItemId, productId: "pizza", returnQuantity: 2, costPrice: 0, returnId: "ret1", saleId: "sale1", performedBy: "cashier1" };

    await returns.recordReturnDisposition({ ...base, discardQuantity: 0 });
    expect(count("stock_batches")).toBe(0);
    expect(count("stock_movements")).toBe(0);

    await returns.recordReturnDisposition({ ...base, returnId: "ret2", discardQuantity: 2 });
    expect(count("stock_batches")).toBe(0);
    expect(count("stock_movements")).toBe(0);
  });

  it("returning a tracked item still restocks", async () => {
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted) VALUES ('b1', 'para', 10, 60, 1, 0)`);
    const saleItemId = await sell("para", { costPrice: 60 });

    await returns.recordReturnDisposition({
      saleItemId, productId: "para", returnQuantity: 2, costPrice: 60, returnId: "ret1", saleId: "sale1", performedBy: "cashier1",
    });

    expect(db.exec("SELECT quantity FROM stock_batches WHERE id = 'b1'")[0].values[0][0]).toBe(9);
  });

  it("returning a tracked sale still restocks its batch after the product is switched to untracked", async () => {
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted) VALUES ('b1', 'para', 10, 60, 1, 0)`);
    const saleItemId = await sell("para", { costPrice: 60 });
    db.run("UPDATE products SET track_stock = 0 WHERE id = 'para'");

    await returns.recordReturnDisposition({
      saleItemId, productId: "para", returnQuantity: 2, costPrice: 60, returnId: "ret1", saleId: "sale1", performedBy: "cashier1",
    });

    expect(db.exec("SELECT quantity FROM stock_batches WHERE id = 'b1'")[0].values[0][0]).toBe(9);
    expect(count("stock_batches")).toBe(1);
  });

  const orderOf = (productId: string, quantity: number): OnlineOrder => ({
    id: `order-${productId}`,
    customer_name: "Jane Doe",
    total_amount: 9000,
    payment_method: "cash",
    order_status: "pending",
    created_at: new Date().toISOString(),
    items: [{ id: "oi1", product_id: productId, quantity, unit_price: 4500, subtotal: 9000, product: { name: "chicken pizza" } }],
  });

  it("an online order of an untracked item has no stock gap, a tracked item at zero stock has one", async () => {
    expect(await fulfilment.findOnlineOrderStockGaps(orderOf("pizza", 2))).toEqual([]);
    expect(await fulfilment.findOnlineOrderStockGaps(orderOf("para", 2))).toHaveLength(1);
  });

  it("an online order line marked unavailable after ordering is still fulfilled", async () => {
    db.run("UPDATE products SET is_available = 0 WHERE id = 'para'");
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted) VALUES ('b1', 'para', 5, 60, 1, 0)`);
    const wrapper = ({ children }: { children: ReactNode }) =>
      React.createElement(QueryClientProvider, { client: new QueryClient() }, children);
    const { result } = renderHook(() => fulfilment.useFulfillOnlineOrderMutation(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ order: orderOf("para", 2), storeId: "store1", cashierId: "c1", storeType: "general" });
    });

    expect(count("sales")).toBe(1);
    expect(count("sale_items")).toBe(1);
    expect(db.exec("SELECT quantity FROM stock_batches WHERE id = 'b1'")[0].values[0][0]).toBe(3);
  });

  it("fulfils an untracked online order line without touching stock and snapshots default_cost_price idempotently", async () => {
    db.run("UPDATE products SET default_cost_price = 1400 WHERE id = 'pizza'");
    db.run(`INSERT INTO products (id, name, selling_price, track_stock, default_cost_price) VALUES ('freebie', 'Complimentary Dish', 1000, 0, 0)`);
    db.run(`INSERT INTO products (id, name, selling_price, track_stock, default_cost_price) VALUES ('unknown-cost', 'Custom Cake', 10000, 0, NULL)`);
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted) VALUES ('b-para', 'para', 5, 60, 1, 0)`);
    db.run("UPDATE products SET default_cost_price = 9999 WHERE id = 'para'");

    const wrapper = ({ children }: { children: ReactNode }) =>
      React.createElement(QueryClientProvider, { client: new QueryClient() }, children);
    const { result } = renderHook(() => fulfilment.useFulfillOnlineOrderMutation(), { wrapper });

    const multiOrder: OnlineOrder = {
      id: "order-costs",
      customer_name: "Jane Doe",
      total_amount: 19500,
      payment_method: "cash",
      order_status: "pending",
      created_at: new Date().toISOString(),
      items: [
        { id: "oi1", product_id: "pizza", quantity: 1, unit_price: 4500, subtotal: 4500, product: { name: "chicken pizza", default_cost_price: 1400 } },
        { id: "oi2", product_id: "freebie", quantity: 1, unit_price: 1000, subtotal: 1000, product: { name: "Complimentary Dish", default_cost_price: 0 } },
        { id: "oi3", product_id: "unknown-cost", quantity: 1, unit_price: 10000, subtotal: 10000, product: { name: "Custom Cake", default_cost_price: null } },
        { id: "oi4", product_id: "para", quantity: 1, unit_price: 4000, subtotal: 4000, product: { name: "paracetamol", default_cost_price: 9999 } },
      ],
    };

    await act(async () => {
      await result.current.mutateAsync({ order: multiOrder, storeId: "store1", cashierId: "c1", storeType: "fashion" });
    });

    const snapshots = () =>
      db.exec("SELECT product_id, stock_batch_id, cost_price FROM sale_items ORDER BY product_id ASC")[0].values;

    expect(snapshots()).toEqual([
      ["freebie", null, 0],
      ["para", "b-para", 60],
      ["pizza", null, 1400],
      ["unknown-cost", null, null],
    ]);

    // Later edits + repeated fulfilment attempt must NOT overwrite the historical snapshot.
    db.run("UPDATE products SET default_cost_price = 2900 WHERE id = 'pizza'");
    await act(async () => {
      await result.current.mutateAsync({ order: multiOrder, storeId: "store1", cashierId: "c1", storeType: "fashion" });
    });

    expect(snapshots()).toEqual([
      ["freebie", null, 0],
      ["para", "b-para", 60],
      ["pizza", null, 1400],
      ["unknown-cost", null, null],
    ]);
    expect(count("sales")).toBe(1);
    expect(count("stock_movements")).toBe(1);
  });

  it("productTracksStock reads NULL and 1 as tracked and 0 as untracked", async () => {
    db.run("UPDATE products SET track_stock = 1 WHERE id = 'para'");
    expect(await stock.productTracksStock("pizza")).toBe(false);
    expect(await stock.productTracksStock("para")).toBe(true);
    db.run("UPDATE products SET track_stock = NULL WHERE id = 'para'");
    expect(await stock.productTracksStock("para")).toBe(true);
    expect(await stock.productTracksStock("missing")).toBe(true);
  });
});
