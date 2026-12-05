import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import type { ReactNode } from "react";
import React from "react";
import type { OnlineOrder } from "@/lib/types/online-order";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/api/client", () => ({
  apiClient: {
    fulfillOnlineOrder: vi.fn(() => Promise.resolve(undefined)),
  },
}));

// Runs against a real in-memory SQLite engine (sql.js), not a mocked insert() - a mocked insert only checks the shape of t…
// Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-use-fulfill-online-order-mutation-test-ts-L20
describe("useFulfillOnlineOrderMutation", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    // store_id etc. are added via the sync-column migrations, not the base
    // SCHEMA_SQL - the hook under test writes them.
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`DELETE FROM sales; DELETE FROM sale_items; DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM sale_item_batches; DELETE FROM products;`);
    vi.clearAllMocks();
  });

  function wrapper({ children }: { children: ReactNode }) {
    const queryClient = new QueryClient();
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  }

  function seedProductWithBatch(productId: string, costPrice: number, quantity: number) {
    db.run(`INSERT INTO products (id, name, selling_price) VALUES (?, 'Test Product', 1000)`, [productId]);
    db.run(
      `INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted) VALUES (?, ?, ?, ?, 1, 0)`,
      [`batch-${productId}`, productId, quantity, costPrice],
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

  it("inserts a valid sales row (real schema, no NOT NULL/unknown-column errors) with the customer name in notes", async () => {
    seedProductWithBatch("p1", 500, 10);
    const { useFulfillOnlineOrderMutation } = await import(
      "@/lib/hooks/use-fulfill-online-order-mutation"
    );
    const { result } = renderHook(() => useFulfillOnlineOrderMutation(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ order, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy" });
    });

    expect(result.current.isError).toBe(false);

    const rows = db.exec(`SELECT transaction_number, subtotal, total_amount, payment_status, notes FROM sales`);
    expect(rows[0]?.values.length).toBe(1);
    const [transactionNumber, subtotal, totalAmount, paymentStatus, notes] = rows[0].values[0];
    expect(typeof transactionNumber).toBe("string");
    expect((transactionNumber as string).length).toBeGreaterThan(0);
    expect(subtotal).toBe(5000);
    expect(totalAmount).toBe(5000);
    expect(paymentStatus).toBe("completed");
    expect(notes).toBe("Online order - Jane Doe");
  });

  it("records the sale_items row and deducts stock for the fulfilled order", async () => {
    seedProductWithBatch("p1", 500, 10);
    const { useFulfillOnlineOrderMutation } = await import(
      "@/lib/hooks/use-fulfill-online-order-mutation"
    );
    const { result } = renderHook(() => useFulfillOnlineOrderMutation(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ order, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy" });
    });

    const itemRows = db.exec(`SELECT product_id, quantity, cost_price FROM sale_items`);
    expect(itemRows[0]?.values).toEqual([["p1", 2, 500]]);

    const batchRows = db.exec(`SELECT quantity FROM stock_batches WHERE product_id = 'p1'`);
    expect(batchRows[0]?.values[0][0]).toBe(8); // 10 - 2
  });

  it("records booked services as sale_services lines without touching stock", async () => {
    seedProductWithBatch("p1", 500, 10);
    const { useFulfillOnlineOrderMutation } = await import(
      "@/lib/hooks/use-fulfill-online-order-mutation"
    );
    const { result } = renderHook(() => useFulfillOnlineOrderMutation(), { wrapper });
    const booking: OnlineOrder = {
      ...order,
      id: "order-booking",
      total_amount: 30000,
      service_items: [
        { id: "os1", service_id: "svc1", quantity: 1, unit_price: "25000.00" as unknown as number, subtotal: "25000.00" as unknown as number, service: { name: "Scaling" } },
      ],
    };

    await act(async () => {
      await result.current.mutateAsync({ order: booking, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy" });
    });

    const serviceRows = db.exec(
      `SELECT ss.service_id, ss.service_name, ss.quantity, ss.total_price, typeof(ss.unit_price), typeof(ss.total_price) FROM sale_services ss JOIN sales s ON s.id = ss.sale_id WHERE s.transaction_number = 'ONL-order-booking'`,
    );
    expect(serviceRows[0]?.values).toEqual([["svc1", "Scaling", 1, 25000, "real", "real"]]);
    const queued = db.exec(`SELECT payload FROM _sync_queue WHERE table_name = 'sale_services' AND operation = 'INSERT'`);
    const pushed = JSON.parse(String(queued[0]?.values[0][0]));
    expect([pushed.unit_price, pushed.total_price]).toEqual([25000, 25000]);
    const batchRows = db.exec(`SELECT quantity FROM stock_batches WHERE product_id = 'p1'`);
    expect(batchRows[0]?.values[0][0]).toBe(8);
  });

  it("generates a distinct transaction_number per fulfillment (not derived from a shared order-id prefix)", async () => {
    seedProductWithBatch("p1", 500, 10);
    const { useFulfillOnlineOrderMutation } = await import(
      "@/lib/hooks/use-fulfill-online-order-mutation"
    );
    const { result: r1 } = renderHook(() => useFulfillOnlineOrderMutation(), { wrapper });

    await act(async () => {
      await r1.current.mutateAsync({ order, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy" });
    });
    await act(async () => {
      await r1.current.mutateAsync({ order: { ...order, id: "order-2" }, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy" });
    });

    const rows = db.exec(`SELECT transaction_number FROM sales ORDER BY created_at`);
    const numbers = rows[0].values.map((v) => v[0]);
    expect(new Set(numbers).size).toBe(2);
  });

  it("writes the local sale BEFORE calling the server, so a server failure can be retried", async () => {
    seedProductWithBatch("p1", 500, 10);
    const { apiClient } = await import("@/lib/api/client");
    vi.mocked(apiClient.fulfillOnlineOrder).mockRejectedValueOnce(new Error("offline"));

    const { useFulfillOnlineOrderMutation } = await import(
      "@/lib/hooks/use-fulfill-online-order-mutation"
    );
    const { result } = renderHook(() => useFulfillOnlineOrderMutation(), { wrapper });

    await act(async () => {
      await result.current
        .mutateAsync({ order, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy" })
        .catch(() => undefined);
    });

    expect(result.current.isError).toBe(true);
    // The local books are correct and already queued for sync; the previous order (server first) left the order server-side fu…
    // Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-use-fulfill-online-order-mutation-test-ts-L147
    expect(db.exec(`SELECT COUNT(*) FROM sales`)[0].values[0][0]).toBe(1);
    expect(db.exec(`SELECT quantity FROM stock_batches WHERE product_id = 'p1'`)[0].values[0][0]).toBe(8);
  });

  it("leaves no partial local write when the stock leg fails", async () => {
    seedProductWithBatch("p1", 500, 10);
    const { useFulfillOnlineOrderMutation } = await import(
      "@/lib/hooks/use-fulfill-online-order-mutation"
    );
    const { result } = renderHook(() => useFulfillOnlineOrderMutation(), { wrapper });

    const twoItemOrder: OnlineOrder = {
      ...order,
      items: [
        { id: "oi1", product_id: "p1", quantity: 2, unit_price: 2500, subtotal: 5000 },
        // sale_items.total_price is NOT NULL, so this line throws part-way through the loop - which previously left items 1..n-1 d…
        // Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-use-fulfill-online-order-mutation-test-ts-L165
        {
          id: "oi2",
          product_id: "p1",
          quantity: 1,
          unit_price: 100,
          subtotal: null as unknown as number,
        },
      ],
    };

    await act(async () => {
      await result.current
        .mutateAsync({ order: twoItemOrder, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy" })
        .catch(() => undefined);
    });

    expect(db.exec(`SELECT COUNT(*) FROM sales`)[0].values[0][0]).toBe(0);
    expect(db.exec(`SELECT quantity FROM stock_batches WHERE product_id = 'p1'`)[0].values[0][0]).toBe(10);
  });

  it("retrying after a server failure does not record a second local sale or deduct stock twice", async () => {
    seedProductWithBatch("p1", 500, 10);
    const { apiClient } = await import("@/lib/api/client");
    vi.mocked(apiClient.fulfillOnlineOrder).mockRejectedValueOnce(new Error("offline"));

    const { useFulfillOnlineOrderMutation } = await import(
      "@/lib/hooks/use-fulfill-online-order-mutation"
    );
    const { result } = renderHook(() => useFulfillOnlineOrderMutation(), { wrapper });

    // First attempt: local leg succeeds, server leg fails - the order stays
    // "pending" server-side, so the modal still offers "Fulfill" on it.
    await act(async () => {
      await result.current
        .mutateAsync({ order, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy" })
        .catch(() => undefined);
    });
    await waitFor(() => expect(result.current.isError).toBe(true));

    // Second attempt (the user pressing Fulfill again): the server call now succeeds. Without recognizing the first attempt's …
    // Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-use-fulfill-online-order-mutation-test-ts-L207
    await act(async () => {
      await result.current.mutateAsync({ order, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy" });
    });
    await waitFor(() => expect(result.current.isError).toBe(false));

    expect(db.exec(`SELECT COUNT(*) FROM sales`)[0].values[0][0]).toBe(1);
    expect(db.exec(`SELECT quantity FROM stock_batches WHERE product_id = 'p1'`)[0].values[0][0]).toBe(8);
    expect(vi.mocked(apiClient.fulfillOnlineOrder)).toHaveBeenCalledTimes(2);
  });

  it("attributes the sale to the cashier via sales.user_id, the column every report reads", async () => {
    seedProductWithBatch("p1", 500, 10);
    const { useFulfillOnlineOrderMutation } = await import(
      "@/lib/hooks/use-fulfill-online-order-mutation"
    );
    const { result } = renderHook(() => useFulfillOnlineOrderMutation(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ order, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy" });
    });

    expect(result.current.isError).toBe(false);

    const rows = db.exec(`SELECT user_id FROM sales`);
    expect(rows[0].values[0][0]).toBe("cashier1");
  });

  it("shows the fulfilled order in the fulfilling device's own cashier-scoped sales query", async () => {
    seedProductWithBatch("p1", 500, 10);
    const { useFulfillOnlineOrderMutation } = await import(
      "@/lib/hooks/use-fulfill-online-order-mutation"
    );
    const { getRecentSales } = await import("@/lib/db/queries/sales");
    const { result } = renderHook(() => useFulfillOnlineOrderMutation(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ order, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy" });
    });

    const mine = await getRecentSales("cashier1");
    expect(mine).toHaveLength(1);
    expect(mine[0].transaction_number).toBe("ONL-order-1");
  });

  // A-57: a product whose only batch is expired was fulfilled silently — full revenue, cost_price 0, no stock_movements row,…
  // Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-use-fulfill-online-order-mutation-test-ts-L254
  describe("a line whose product has no sellable stock", () => {
    function seedProductWithExpiredBatch(productId: string, costPrice: number, quantity: number) {
      const expired = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      db.run(`INSERT INTO products (id, name, selling_price) VALUES (?, 'Expired Product', 1000)`, [productId]);
      db.run(
        `INSERT INTO stock_batches (id, product_id, quantity, cost_price, expiry_date, is_active, _deleted) VALUES (?, ?, ?, ?, ?, 1, 0)`,
        [`batch-${productId}`, productId, quantity, costPrice, expired],
      );
    }

    it("still writes a stock_movements row and deducts the expired batch", async () => {
      seedProductWithExpiredBatch("p1", 500, 10);
      const { useFulfillOnlineOrderMutation } = await import(
        "@/lib/hooks/use-fulfill-online-order-mutation"
      );
      const { result } = renderHook(() => useFulfillOnlineOrderMutation(), { wrapper });

      await act(async () => {
        await result.current.mutateAsync({ order, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy" });
      });

      const movements = db.exec(
        `SELECT quantity, stock_batch_id FROM stock_movements WHERE product_id = 'p1'`,
      );
      expect(movements[0]?.values.length).toBe(1);
      expect(movements[0]?.values[0][0]).toBe(-2);
      expect(movements[0]?.values[0][1]).toBe("batch-p1");

      const batchRows = db.exec(`SELECT quantity FROM stock_batches WHERE id = 'batch-p1'`);
      expect(batchRows[0]?.values[0][0]).toBe(8);
    });

    it("is reported by findOnlineOrderStockGaps so the UI can warn before fulfilling", async () => {
      seedProductWithExpiredBatch("p1", 500, 10);
      const { findOnlineOrderStockGaps } = await import(
        "@/lib/hooks/use-fulfill-online-order-mutation"
      );

      const gaps = await findOnlineOrderStockGaps(order);
      expect(gaps).toHaveLength(1);
      expect(gaps[0]).toMatchObject({ productId: "p1", requested: 2, available: 0 });
    });

    it("reports a partial shortfall too, and reports nothing when stock covers the order", async () => {
      seedProductWithBatch("p1", 500, 1);
      const { findOnlineOrderStockGaps } = await import(
        "@/lib/hooks/use-fulfill-online-order-mutation"
      );

      expect(await findOnlineOrderStockGaps(order)).toMatchObject([
        { productId: "p1", requested: 2, available: 1 },
      ]);

      db.run(`UPDATE stock_batches SET quantity = 5 WHERE id = 'batch-p1'`);
      expect(await findOnlineOrderStockGaps(order)).toEqual([]);
    });
  });

  describe("an oversell on a store that sells past recorded stock", () => {
    async function fulfillZeroStock(recordShortfallAsOwed: boolean) {
      seedProductWithBatch("p1", 700, 0);
      const { useFulfillOnlineOrderMutation } = await import("@/lib/hooks/use-fulfill-online-order-mutation");
      const { result } = renderHook(() => useFulfillOnlineOrderMutation(), { wrapper });
      await act(async () => {
        await result.current.mutateAsync({ order, storeId: "store1", cashierId: "cashier1", storeType: "pharmacy", recordShortfallAsOwed });
      });
    }

    const owedRows = () =>
      db.exec(`SELECT quantity FROM stock_movements WHERE reference_type = 'backorder'`)[0]?.values ?? [];

    it("records the units as owed when the setting is on, costed at the last purchase cost", async () => {
      await fulfillZeroStock(true);

      expect(owedRows()).toEqual([[2]]);
      expect(db.exec(`SELECT cost_price FROM sale_items`)[0].values).toEqual([[700]]);
      expect(db.exec(`SELECT quantity FROM stock_batches WHERE id = 'batch-p1'`)[0].values[0][0]).toBe(0);
    });

    it("leaves today's accidental deficit when the setting is off", async () => {
      await fulfillZeroStock(false);

      expect(owedRows()).toEqual([]);
    });
  });

  describe("online orders with linked add-ons", () => {
    it("aggregates stock gaps across multiple lines sharing the same add-on product_id", async () => {
      seedProductWithBatch("cola", 300, 3);
      db.run(`INSERT INTO products (id, name, selling_price, track_stock) VALUES ('pizza', 'Chicken Pizza', 7000, 0)`);
      const { findOnlineOrderStockGaps } = await import("@/lib/hooks/use-fulfill-online-order-mutation");

      const gaps = await findOnlineOrderStockGaps({
        ...order,
        id: "order-gaps",
        items: [
          { id: "oi1", product_id: "pizza", quantity: 1, unit_price: 7000, subtotal: 7000, parent_line_id: null, product: { name: "Chicken Pizza" } },
          { id: "oi2", product_id: "cola", quantity: 2, unit_price: 500, subtotal: 1000, parent_line_id: "oi1", product: { name: "Canned Cola" } },
          { id: "oi3", product_id: "pizza", quantity: 1, unit_price: 7000, subtotal: 7000, parent_line_id: null, product: { name: "Chicken Pizza" } },
          { id: "oi4", product_id: "cola", quantity: 2, unit_price: 500, subtotal: 1000, parent_line_id: "oi3", product: { name: "Canned Cola" } },
        ],
      });

      expect(gaps).toEqual([{ productId: "cola", productName: "Canned Cola", requested: 4, available: 3 }]);
    });

    it("maps online_order_items.parent_line_id onto persisted sale_items rows", async () => {
      db.run(`INSERT INTO products (id, name, selling_price, track_stock) VALUES ('pizza', 'Chicken Pizza', 7000, 0)`);
      db.run(`INSERT INTO products (id, name, selling_price, track_stock, is_addon) VALUES ('cheese', 'Extra Cheese', 500, 0, 1)`);
      const { useFulfillOnlineOrderMutation } = await import("@/lib/hooks/use-fulfill-online-order-mutation");
      const { result } = renderHook(() => useFulfillOnlineOrderMutation(), { wrapper });

      await act(async () => {
        await result.current.mutateAsync({
          order: {
            ...order,
            id: "order-addons-1",
            total_amount: 8000,
            items: [
              // Put child before parent intentionally to test parent-first persistence.
              { id: "oi-c1", product_id: "cheese", quantity: 2, unit_price: 500, subtotal: 1000, parent_line_id: "oi-p1", product: { name: "Extra Cheese" } },
              { id: "oi-p1", product_id: "pizza", quantity: 1, unit_price: 7000, subtotal: 7000, parent_line_id: null, product: { name: "Chicken Pizza" } },
            ],
          },
          storeId: "store1",
          cashierId: "cashier1",
          storeType: "restaurant",
        });
      });

      const rows = db.exec(`SELECT id, product_id, parent_line_id FROM sale_items`)[0].values as [string, string, string | null][];
      const parent = rows.find((r) => r[1] === "pizza");
      const child = rows.find((r) => r[1] === "cheese");
      expect(parent?.[2]).toBeNull();
      expect(child?.[2]).toBe(parent?.[0]);
    });
  });
});
