import React from "react";
import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import initSqlJs, { type Database } from "sql.js";

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    vatPercentage: 0,
    storeProfile: { currency: "NGN", name: "Bistro" },
  }),
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ canCustomizeTheme: false, canRemoveBranding: false }),
}));
vi.mock("@/lib/hooks/use-uppercase-display", () => ({
  useUppercaseDisplayClass: () => "",
}));
vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
}));
vi.mock("react-barcode", () => ({ default: () => null }));

const STORE_ID = "store-sale-hier-1";

describe("POS sale parent_line_id persistence, counts, receipts & details", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let writeSaleTransaction: typeof import("@/lib/hooks/pos-sale-writer").writeSaleTransaction;
  let getRecentSales: typeof import("@/lib/db/queries/sales").getRecentSales;
  let getTransactionDetails: typeof import("@/lib/db/queries/sales").getTransactionDetails;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ writeSaleTransaction } = await import("@/lib/hooks/pos-sale-writer"));
    ({ getRecentSales, getTransactionDetails } = await import("@/lib/db/queries/sales"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId(STORE_ID);
    localStorage.setItem("dumos_user", JSON.stringify({ id: "cashier-1" }));
  });

  beforeEach(() => {
    db.run(
      "DELETE FROM sale_item_batches; DELETE FROM sale_items; DELETE FROM sales; DELETE FROM stock_movements; DELETE FROM stock_batches; DELETE FROM products;",
    );
    db.run(
      `INSERT INTO products (id, name, strength, selling_price, track_stock, is_addon, store_id, _deleted)
       VALUES ('pizza-1', 'Chicken Pizza', 'Medium', 7000, 0, NULL, '${STORE_ID}', 0)`,
    );
    db.run(
      `INSERT INTO products (id, name, selling_price, track_stock, is_addon, store_id, _deleted)
       VALUES ('addon-cheese', 'Extra Cheese', 500, 0, 1, '${STORE_ID}', 0)`,
    );
  });

  it("writes parent sale_items first, maps child parent_line_id, and counts only root units in item_count", async () => {
    const saleId = await writeSaleTransaction({
      cart: [
        // Deliberately place child before parent in cart to confirm parent-first write order.
        {
          id: "c1",
          product_id: "addon-cheese",
          parent_cart_line_id: "p-line-1",
          per_unit_qty: 2,
          price_override: 450,
          name: "Extra Cheese",
          generic_name: "",
          strength: "",
          unit_price: 450,
          original_unit_price: 500,
          cost_price: 100,
          stock: 0,
          track_stock: false,
          is_addon: true,
          quantity: 2,
          subtotal: 900,
        },
        {
          id: "p-line-1",
          product_id: "pizza-1",
          parent_cart_line_id: null,
          name: "Chicken Pizza",
          generic_name: "",
          strength: "Medium",
          unit_price: 7000,
          original_unit_price: 7000,
          cost_price: 3000,
          stock: 0,
          track_stock: false,
          is_addon: false,
          quantity: 1,
          subtotal: 7000,
        },
        {
          id: "p-line-2",
          product_id: "pizza-1",
          parent_cart_line_id: null,
          name: "Chicken Pizza",
          generic_name: "",
          strength: "Medium",
          unit_price: 7000,
          original_unit_price: 7000,
          cost_price: 3000,
          stock: 0,
          track_stock: false,
          is_addon: false,
          quantity: 1,
          subtotal: 7000,
        },
        {
          id: "c2",
          product_id: "addon-cheese",
          parent_cart_line_id: "p-line-2",
          per_unit_qty: 1,
          price_override: 450,
          name: "Extra Cheese",
          generic_name: "",
          strength: "",
          unit_price: 450,
          original_unit_price: 500,
          cost_price: 100,
          stock: 0,
          track_stock: false,
          is_addon: true,
          quantity: 1,
          subtotal: 450,
        },
      ],
      subtotal: 15350,
      tax: 0,
      total: 15350,
      discount: 0,
      rawDiscount: 0,
      discountType: "fixed",
      redeemedOption: null,
      selectedCustomer: null,
      canUseLoyaltyProgram: false,
      isResellerSale: false,
      markupType: null,
      resellerCommissionPercentage: 0,
      resellerMarkup: 0,
      resellerCommissionAmount: 0,
      paymentMethod: "cash",
      amountPaid: "15350",
      paymentSplits: [],
      selectedAccountId: "",
      saleNote: "",
      isRefillDispense: false,
      cashierId: "cashier-1",
      transactionNumber: "DRX-HIER-001",
      earnedPoints: 0,
      storeType: "restaurant",
    });

    const rows = db.exec(
      `SELECT id, product_id, parent_line_id, quantity FROM sale_items WHERE sale_id = '${saleId}'`,
    )[0].values as [string, string, string | null, number][];
    const parents = rows.filter((r) => r[1] === "pizza-1");
    const children = rows.filter((r) => r[1] === "addon-cheese");
    expect(parents).toHaveLength(2);
    expect(children).toHaveLength(2);
    expect(parents.every((p) => p[2] === null)).toBe(true);
    const parentIds = new Set(parents.map((p) => p[0]));
    expect(children.every((c) => c[2] !== null && parentIds.has(c[2]))).toBe(true);
    expect(children[0][2]).not.toBe(children[1][2]);

    const recent = await getRecentSales();
    const saleSummary = recent.find((s) => s.id === saleId);
    expect(saleSummary?.item_count).toBe(2);

    const details = await getTransactionDetails(saleId, "restaurant");
    expect(details.items[0].product_id).toBe("pizza-1");
    expect(details.items[1].parent_line_id).toBe(details.items[0].id);
    expect(details.items[2].product_id).toBe("pizza-1");
    expect(details.items[3].parent_line_id).toBe(details.items[2].id);
  });

  it("formats receipts and transaction details with child add-ons indented below parent", async () => {
    const { cartToReceiptTransaction } = await import("@/components/pos/cart-to-receipt-transaction");
    const { saleToReceiptTransaction } = await import("@/components/pos/sale-to-receipt-transaction");
    const { ReceiptView } = await import("@/components/pos/receipt-view");
    const { TransactionItemsView } = await import("@/components/pos/transaction-items-view");

    const receiptTx = cartToReceiptTransaction(
      [
        {
          id: "c1",
          product_id: "addon-cheese",
          parent_cart_line_id: "p1",
          name: "Extra Cheese",
          generic_name: "",
          strength: "",
          unit_price: 500,
          original_unit_price: 500,
          stock: 0,
          quantity: 2,
          subtotal: 1000,
        },
        {
          id: "p1",
          product_id: "pizza-1",
          parent_cart_line_id: null,
          name: "Chicken Pizza",
          generic_name: "",
          strength: "Medium",
          unit_price: 7000,
          original_unit_price: 7000,
          stock: 0,
          quantity: 1,
          subtotal: 7000,
        },
      ],
      8000,
      0,
      0,
      8000,
      null,
      "Ada",
      "restaurant",
    );

    expect(receiptTx.items[0].id).toBe("p1");
    expect(receiptTx.items[1].parent_line_id).toBe("p1");

    const fromSale = saleToReceiptTransaction(
      { id: "s1", transaction_number: "TXN-1", subtotal: 8000, total_amount: 8000 },
      [
        { id: "si-c1", sale_id: "s1", product_id: "addon-cheese", parent_line_id: "si-p1", product_name: "Extra Cheese", quantity: 2, unit_price: 500, total_price: 1000 },
        { id: "si-p1", sale_id: "s1", product_id: "pizza-1", parent_line_id: null, product_name: "Chicken Pizza (Medium)", quantity: 1, unit_price: 7000, total_price: 7000 },
      ],
    );
    expect(fromSale.items[0].id).toBe("si-p1");
    expect(fromSale.items[1].parent_line_id).toBe("si-p1");

    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(ReceiptView, { transaction: receiptTx }),
        React.createElement(TransactionItemsView, {
          items: [
            { id: "si-p1", sale_id: "s1", product_id: "pizza-1", parent_line_id: null, product_name: "Chicken Pizza (Medium)", quantity: 1, unit_price: 7000, total_price: 7000 },
            { id: "si-c1", sale_id: "s1", product_id: "addon-cheese", parent_line_id: "si-p1", product_name: "Extra Cheese", quantity: 2, unit_price: 500, total_price: 1000 },
          ],
        }),
      ),
    );

    expect(screen.getAllByText(/\+ Extra Cheese/i).length).toBeGreaterThanOrEqual(2);
  });
});
