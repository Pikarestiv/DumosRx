import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

const SALE_DAY = "2026-11-20";
const saleInstant = new Date(2026, 10, 20, 12, 0, 0, 0).toISOString();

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
};

const pizzaLine = {
  id: "p1",
  name: "chicken pizza",
  generic_name: "",
  strength: "Medium",
  unit_price: 4500,
  original_unit_price: 4500,
  stock: 5,
  quantity: 1,
  subtotal: 4500,
  cost_price: 2000,
};

describe("sale line name snapshot", () => {
  let db: Database;
  let sales: typeof import("@/lib/db/queries/sales");
  let writeSaleTransaction: typeof import("@/lib/hooks/pos-sale-writer").writeSaleTransaction;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    sales = await import("@/lib/db/queries/sales");
    ({ writeSaleTransaction } = await import("@/lib/hooks/pos-sale-writer"));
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
       DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM _sync_queue; DELETE FROM audit_logs;`,
    );
    db.run(`INSERT INTO products (id, name, strength, selling_price) VALUES ('p1', 'chicken pizza', 'Medium', 4500)`);
    db.run(
      `INSERT INTO stock_batches (id, product_id, batch_number, quantity, cost_price, is_active, _deleted, created_at)
       VALUES ('b1', 'p1', 'B1', 5, 2000, 1, 0, '2026-11-01')`,
    );
  });

  const sellPizza = () =>
    writeSaleTransaction({
      ...baseSale,
      cart: [pizzaLine],
      subtotal: 4500,
      total: 4500,
      amountPaid: "4500",
      transactionNumber: "TXN-PIZZA",
      storeType: "restaurant",
    });

  const insertPreUpdateSale = () => {
    db.run(
      `INSERT INTO sales (id, transaction_number, subtotal, total_amount, transaction_date, created_at, _deleted)
       VALUES ('old', 'TXN-OLD', 4500, 4500, ?, ?, 0)`,
      [saleInstant, saleInstant],
    );
    db.run(
      `INSERT INTO sale_items (id, sale_id, product_id, product_name, quantity, unit_price, cost_price, total_price, created_at, _deleted)
       VALUES ('si-old', 'old', 'p1', NULL, 1, 4500, 2000, 4500, ?, 0)`,
      [saleInstant],
    );
  };

  const renamePizza = () => db.run("UPDATE products SET name = 'pepperoni', strength = 'Large' WHERE id = 'p1'");

  it("stores the displayed name with its size at sale time", async () => {
    await sellPizza();

    expect(db.exec("SELECT product_name FROM sale_items")[0].values).toEqual([["chicken pizza – Medium"]]);
  });

  it("stores the bare name for a pharmacy sale", async () => {
    await writeSaleTransaction({
      ...baseSale,
      cart: [{ ...pizzaLine, name: "paracetamol", strength: "500mg" }],
      subtotal: 4500,
      total: 4500,
      amountPaid: "4500",
      transactionNumber: "TXN-PARA",
      storeType: "pharmacy",
    });

    expect(db.exec("SELECT product_name FROM sale_items")[0].values).toEqual([["paracetamol"]]);
  });

  it("a renamed product does not rewrite a past receipt", async () => {
    const saleId = await sellPizza();
    renamePizza();

    const { items } = await sales.getTransactionDetails(saleId, "restaurant");
    expect(items[0].product_name).toBe("chicken pizza – Medium");
  });

  it("a pre-update line falls back to the live name and size", async () => {
    insertPreUpdateSale();
    renamePizza();

    expect((await sales.getTransactionDetails("old", "restaurant")).items[0].product_name).toBe("pepperoni – Large");
    expect((await sales.getTransactionDetails("old", "pharmacy")).items[0].product_name).toBe("pepperoni");
  });

  it("never shows the size twice", async () => {
    const saleId = await sellPizza();

    const { items } = await sales.getTransactionDetails(saleId, "restaurant");
    expect(items[0].product_name?.split(" – ")).toHaveLength(2);
  });

  it("getSaleItems names lines from the snapshot, falling back to the live name", async () => {
    const saleId = await sellPizza();
    insertPreUpdateSale();
    renamePizza();

    expect((await sales.getSaleItems(saleId, "restaurant"))[0].product_name).toBe("chicken pizza – Medium");
    expect((await sales.getSaleItems("old", "restaurant"))[0].product_name).toBe("pepperoni – Large");
  });

  it("the daily close lists the snapshot name", async () => {
    insertPreUpdateSale();
    db.run("UPDATE sale_items SET product_name = 'chicken pizza – Medium' WHERE id = 'si-old'");
    renamePizza();

    const { itemsToday } = await sales.getDailyCloseData(SALE_DAY, "restaurant");
    expect(itemsToday.map((i) => i.product_name)).toEqual(["chicken pizza – Medium"]);
  });

  it("SALE_LINE_NAMES_SQL searches the snapshot after a rename", async () => {
    insertPreUpdateSale();
    db.run("UPDATE sale_items SET product_name = 'chicken pizza – Medium' WHERE id = 'si-old'");
    renamePizza();

    const recent = await sales.getRecentSales(undefined, { from: SALE_DAY, to: SALE_DAY });
    expect(recent.find((s) => s.id === "old")?.item_names).toBe("chicken pizza – Medium");
  });

  it("SALE_LINE_NAMES_SQL falls back to the live name for a pre-update line", async () => {
    insertPreUpdateSale();

    const recent = await sales.getRecentSales(undefined, { from: SALE_DAY, to: SALE_DAY });
    expect(recent.find((s) => s.id === "old")?.item_names).toBe("chicken pizza");
  });
});
