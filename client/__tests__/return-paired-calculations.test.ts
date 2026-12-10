import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import React from "react";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

describe("paired partial returns calculations, disposition & COGS", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("store-ret-1");
    localStorage.setItem("dumos_user", JSON.stringify({ id: "cashier-1" }));
  });

  beforeEach(() => {
    db.run(`
      DELETE FROM loyalty_transactions; DELETE FROM return_services; DELETE FROM return_items;
      DELETE FROM returns; DELETE FROM sale_item_batches; DELETE FROM sale_services;
      DELETE FROM sale_items; DELETE FROM sales; DELETE FROM stock_movements;
      DELETE FROM stock_batches; DELETE FROM customers; DELETE FROM products; DELETE FROM _sync_queue;
    `);
  });

  it("calculates proportional refund with sale discount/tax and clamps cumulative multi-step returns at sale.total_amount", async () => {
    const { calculateProportionalRefund } = await import("@/lib/utils/pos-calculations");

    // Pizza 7000 + Cheese 500 + Chicken 1000 = subtotal 8500; sale discount 500 => total 8000.
    const chickenRefund = calculateProportionalRefund({
      itemsSubtotal: 1000,
      saleSubtotal: 8500,
      saleTaxAmount: 0,
      saleDiscountAmount: 500,
      saleTotalAmount: 8000,
      alreadyRefundedAmount: 0,
    });
    expect(chickenRefund).toBe(941.18);

    // Remaining Pizza 7000 + Cheese 500 = 7500 -> raw proportional would be 7058.82, clamped to 8000 - 941.18 = 7058.82.
    const restRefund = calculateProportionalRefund({
      itemsSubtotal: 7500,
      saleSubtotal: 8500,
      saleTaxAmount: 0,
      saleDiscountAmount: 500,
      saleTotalAmount: 8000,
      alreadyRefundedAmount: chickenRefund,
    });
    expect(restRefund).toBe(7058.82);

    // Force rounding edge: if already refunded 7999.90 out of 8000, cap strictly at 0.10.
    const capped = calculateProportionalRefund({
      itemsSubtotal: 500,
      saleSubtotal: 8500,
      saleTaxAmount: 0,
      saleDiscountAmount: 0,
      saleTotalAmount: 8000,
      alreadyRefundedAmount: 7999.9,
    });
    expect(capped).toBe(0.1);
  });

  it("persists return_items.sale_item_id, includes returned services in loyalty returnShare, and scopes batch restoration by sale_item_id", async () => {
    const today = new Date().toISOString();
    db.run(
      `INSERT INTO customers (id, store_id, first_name, last_name, loyalty_points, _deleted)
       VALUES ('cust-1', 'store-ret-1', 'Ada', 'Obi', 100, 0)`,
    );
    db.run(
      `INSERT INTO products (id, name, selling_price, track_stock, is_addon, store_id, _deleted)
       VALUES ('pizza', 'Chicken Pizza', 7000, 0, NULL, 'store-ret-1', 0),
              ('cola', 'Canned Cola', 1000, 1, 1, 'store-ret-1', 0)`,
    );
    db.run(
      `INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted, store_id)
       VALUES ('batch-cola-1', 'cola', 6, 400, 1, 0, 'store-ret-1')`,
    );
    db.run(
      `INSERT INTO sales (id, store_id, customer_id, user_id, transaction_number, subtotal, tax_amount, discount_total, total_amount, amount_paid, payment_method, points_earned, points_redeemed, transaction_date, _deleted)
       VALUES ('sale-1', 'store-ret-1', 'cust-1', 'cashier-1', 'DRX-R1', 10000, 0, 0, 10000, 10000, 'cash', 100, 0, ?, 0)`,
      [today],
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, parent_line_id, product_id, quantity, unit_price, cost_price, total_price, _deleted)
       VALUES ('si-p1', 'sale-1', NULL, 'pizza', 1, 7000, 0, 7000, 0),
              ('si-c1', 'sale-1', 'si-p1', 'cola', 2, 1000, 400, 2000, 0),
              ('si-c2', 'sale-1', 'si-p1', 'cola', 1, 1000, 600, 1000, 0)`,
    );
    // Simulate first cola line partially consumed from batch-cola-1; second cola line came from batch-cola-1 too.
    db.run(
      `INSERT INTO sale_item_batches (id, sale_item_id, stock_batch_id, quantity)
       VALUES ('sib-1', 'si-c1', 'batch-cola-1', 2), ('sib-2', 'si-c2', 'batch-cola-1', 1)`,
    );

    const { useProcessReturnMutation } = await import("@/lib/hooks/use-process-return-mutation");
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: new QueryClient() }, children);
    const { result } = renderHook(() => useProcessReturnMutation(), { wrapper });

    // Return all 2 of si-c1 first (2000 out of 10000 = 20% => 20 points clawback).
    await act(async () => {
      await result.current.mutateAsync({
        sale: {
          id: "sale-1",
          transaction_number: "DRX-R1",
          customer_id: "cust-1",
          subtotal: 10000,
          tax_amount: 0,
          discount_total: 0,
          total_amount: 10000,
          amount_paid: 10000,
          payment_method: "cash",
          points_earned: 100,
          points_redeemed: 0,
        },
        userId: "cashier-1",
        reason: "Changed mind",
        totalRefund: 2000,
        itemsToReturn: [
          {
            id: "si-c1",
            sale_id: "sale-1",
            product_id: "cola",
            quantity: 2,
            unit_price: 1000,
            cost_price: 400,
            total_price: 2000,
            returnQuantity: 2,
          },
        ],
        saleItems: [
          { id: "si-p1", sale_id: "sale-1", product_id: "pizza", quantity: 1, unit_price: 7000, total_price: 7000 },
          { id: "si-c1", sale_id: "sale-1", product_id: "cola", quantity: 2, unit_price: 1000, total_price: 2000 },
          { id: "si-c2", sale_id: "sale-1", product_id: "cola", quantity: 1, unit_price: 1000, total_price: 1000 },
        ],
      });
    });

    const pairedRows = db.exec("SELECT sale_item_id, quantity FROM return_items")[0].values;
    expect(pairedRows).toEqual([["si-c1", 2]]);
    expect(db.exec("SELECT loyalty_points FROM customers WHERE id = 'cust-1'")[0].values[0][0]).toBe(80);

    const { getBIMetrics } = await import("@/lib/db/queries/bi-metrics");
    const dayStart = `${today.slice(0, 10)}T00:00:00.000Z`;
    const metricsAfterFirst = await getBIMetrics(dayStart, "2020-01-01T00:00:00.000Z");
    expect(metricsAfterFirst.totalRefundsData[0]?.total).toBe(2000);
    expect(metricsAfterFirst.returnedCogsData[0]?.total).toBe(800);

    // Return si-c2 (qty 1) now: must still restore onto its own batch-cola-1 layer (not blocked by si-c1 having restored 2!).
    await act(async () => {
      await result.current.mutateAsync({
        sale: {
          id: "sale-1",
          transaction_number: "DRX-R1",
          customer_id: "cust-1",
          subtotal: 10000,
          tax_amount: 0,
          discount_total: 0,
          total_amount: 10000,
          amount_paid: 10000,
          payment_method: "cash",
          points_earned: 100,
          points_redeemed: 0,
        },
        userId: "cashier-1",
        reason: "Wrong drink",
        totalRefund: 1000,
        itemsToReturn: [
          {
            id: "si-c2",
            sale_id: "sale-1",
            product_id: "cola",
            quantity: 1,
            unit_price: 1000,
            cost_price: 600,
            total_price: 1000,
            returnQuantity: 1,
          },
        ],
        saleItems: [
          { id: "si-p1", sale_id: "sale-1", product_id: "pizza", quantity: 1, unit_price: 7000, total_price: 7000 },
          { id: "si-c1", sale_id: "sale-1", product_id: "cola", quantity: 2, unit_price: 1000, returned_quantity: 2, total_price: 2000 },
          { id: "si-c2", sale_id: "sale-1", product_id: "cola", quantity: 1, unit_price: 1000, total_price: 1000 },
        ],
      });
    });

    const returnMovements = db.exec(
      "SELECT stock_batch_id, quantity FROM stock_movements WHERE movement_type = 'return' ORDER BY quantity DESC",
    )[0].values;
    expect(returnMovements).toEqual([
      ["batch-cola-1", 2],
      ["batch-cola-1", 1],
    ]);

    const metricsAfterSecond = await getBIMetrics(dayStart, "2020-01-01T00:00:00.000Z");
    expect(metricsAfterSecond.totalRefundsData[0]?.total).toBe(3000);
    expect(metricsAfterSecond.returnedCogsData[0]?.total).toBe(1400);
  });
});
