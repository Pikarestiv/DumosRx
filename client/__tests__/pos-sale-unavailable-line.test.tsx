import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import React, { type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";
import type { HeldTransaction } from "@/lib/db/queries/sales";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), info: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ vatPercentage: 0, storeProfile: { uppercase_display_enabled: 0 } }),
}));

vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ canUseLoyaltyProgram: false, canSellWithoutStock: false }),
}));

vi.mock("@/lib/hooks/use-stock-visibility", () => ({
  useStockVisibility: () => ({ canSeeQuantities: true }),
}));

const baseSale = {
  tax: 0,
  discount: 0,
  rawDiscount: 0,
  discountType: "fixed" as const,
  redeemedOption: null,
  selectedCustomer: null,
  canUseLoyaltyProgram: false,
  isResellerSale: false,
  markupType: null,
  resellerCommissionPercentage: 0,
  resellerMarkup: 0,
  resellerCommissionAmount: 0,
  paymentMethod: "cash" as const,
  paymentSplits: [],
  selectedAccountId: "",
  saleNote: "",
  isRefillDispense: false,
  cashierId: "cashier-1",
  earnedPoints: 0,
  transactionNumber: "TXN-1",
};

describe("completing a sale with a line marked unavailable", () => {
  let db: Database;
  let writer: typeof import("@/lib/hooks/pos-sale-writer");
  let products: typeof import("@/lib/db/queries/products");

  const count = (table: string) => Number(db.exec(`SELECT COUNT(*) FROM ${table}`)[0].values[0][0]);

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    writer = await import("@/lib/hooks/pos-sale-writer");
    products = await import("@/lib/db/queries/products");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId(null);
  });

  beforeEach(async () => {
    db.run(
      `DELETE FROM products; DELETE FROM sales; DELETE FROM sale_items; DELETE FROM stock_batches;
       DELETE FROM stock_movements; DELETE FROM held_transactions; DELETE FROM audit_logs; DELETE FROM _sync_queue;`,
    );
    db.run(`INSERT INTO products (id, name, strength, selling_price, track_stock) VALUES ('pizza', 'chicken pizza', 'Medium', 4500, 0)`);
    db.run(`INSERT INTO products (id, name, selling_price) VALUES ('cola', 'cola', 500)`);
    db.run(`INSERT INTO stock_batches (id, product_id, batch_number, quantity, cost_price, is_active, _deleted) VALUES ('b1', 'cola', 'B1', 10, 300, 1, 0)`);
    const { clearPOSCartStorage } = await import("@/lib/hooks/use-pos-cart");
    clearPOSCartStorage();
  });

  it("reads untracked as not tracking stock and a missing availability as available", async () => {
    const list = await products.getProductsWithStock();
    const byId = new Map(list.map((p) => [p.id, p]));

    expect(byId.get("pizza")).toMatchObject({ track_stock: false, is_available: true, variant_group: null });
    expect(byId.get("cola")).toMatchObject({ track_stock: true, is_available: true, stock: 10 });
  });

  it("refuses the sale and names the item when it was marked unavailable after it was added", async () => {
    const [pizza] = (await products.getProductsWithStock()).filter((p) => p.id === "pizza");
    const cart = [{ ...pizza, quantity: 2, subtotal: 9000, original_unit_price: 4500 }];
    await products.setProductAvailability("pizza", false);

    await expect(
      writer.writeSaleTransaction({ ...baseSale, cart, subtotal: 9000, total: 9000, amountPaid: "9000", storeType: "restaurant" }),
    ).rejects.toThrow("Chicken Pizza is sold out");
    expect(count("sales")).toBe(0);
    expect(count("sale_items")).toBe(0);
  });

  it("refuses to complete a resumed held sale holding an item marked unavailable while it was held", async () => {
    const { usePOSCart } = await import("@/lib/hooks/use-pos-cart");
    const { usePOSHeldTransactions } = await import("@/lib/hooks/use-pos-held-transactions");
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);
    const useTill = (list: Awaited<ReturnType<typeof products.getProductsWithStock>>) => {
      const cart = usePOSCart(list);
      const held = usePOSHeldTransactions({
        cart: cart.cart, total: cart.total, discount: 0, discountType: "fixed", selectedCustomer: null,
        clearCart: cart.clearCart, setSelectedCustomer: () => {}, products: list, restoreCart: cart.restoreCart,
        customers: [], setShowHeldDialog: () => {}, isResellerSale: false, markupType: null,
      });
      return { ...cart, ...held };
    };
    const { result, rerender } = renderHook(({ list }) => useTill(list), {
      wrapper,
      initialProps: { list: await products.getProductsWithStock() },
    });

    const [pizza, cola] = await products.getProductsWithStock();
    act(() => result.current.addToCart(cola));
    act(() => result.current.addToCart(pizza));
    await act(() => result.current.handleHoldTransaction());
    expect(result.current.cart).toEqual([]);

    await products.setProductAvailability("pizza", false);
    rerender({ list: await products.getProductsWithStock() });
    const { columns, values } = db.exec("SELECT * FROM held_transactions")[0];
    const held = Object.fromEntries(columns.map((c, i) => [c, values[0][i]])) as unknown as HeldTransaction;
    await act(() => result.current.handleRecallTransaction(held));
    expect(result.current.cart.map((line) => line.id).sort()).toEqual(["cola", "pizza"]);

    await expect(
      writer.writeSaleTransaction({
        ...baseSale, cart: result.current.cart, subtotal: 5000, total: 5000, amountPaid: "5000", storeType: "restaurant",
      }),
    ).rejects.toThrow("Chicken Pizza is sold out");
    expect(count("sales")).toBe(0);
    expect(db.exec("SELECT quantity FROM stock_batches WHERE id = 'b1'")[0].values).toEqual([[10]]);
  });
});
