import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

// Exercises getActiveProductsForPO() against a genuine in-memory SQLite engine.
// Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-procurement-products-test-ts-L9
describe("getActiveProductsForPO", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let getActiveProductsForPO: typeof import("@/lib/db/queries/procurement").getActiveProductsForPO;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    const procurement = await import("@/lib/db/queries/procurement");
    getActiveProductsForPO = procurement.getActiveProductsForPO;

    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(`
      CREATE TABLE products (
        id TEXT PRIMARY KEY, name TEXT, base_unit TEXT, bulk_unit TEXT, units_per_bulk INTEGER,
        selling_price REAL, generic_name TEXT, manufacturer TEXT, strength TEXT,
        dosage_form TEXT, barcode TEXT, reorder_level INTEGER DEFAULT 10, track_stock INTEGER, _deleted INTEGER DEFAULT 0
      );
      CREATE TABLE stock_batches (
        id TEXT PRIMARY KEY, product_id TEXT, quantity INTEGER, cost_price REAL,
        batch_number TEXT, created_at TEXT, is_active INTEGER DEFAULT 1, _deleted INTEGER DEFAULT 0
      );
    `);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`DELETE FROM products; DELETE FROM stock_batches;`);
  });

  it("returns the catalog fields the PO item search matches on, so the builder's one product list can feed its combobox", async () => {
    db.run(`INSERT INTO products (id, name, base_unit, bulk_unit, units_per_bulk, generic_name) VALUES ('prod1', 'Panadol Extra', 'Tablet', 'Carton', 100, 'Paracetamol')`);

    const products = await getActiveProductsForPO();

    expect(products.find((p) => p.id === "prod1")?.generic_name).toBe(
      "Paracetamol",
    );
  });

  it("returns the most recent purchase cost and total stock quantity across active batches", async () => {
    db.run(`INSERT INTO products (id, name, base_unit, bulk_unit, units_per_bulk) VALUES ('prod1', 'Panadol', 'Tablet', 'Carton', 100)`);
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted, created_at) VALUES
      ('b1', 'prod1', 100, 4, 1, 0, '2026-10-01 10:00:00'),
      ('b2', 'prod1', 50, 6, 1, 0, '2026-10-02 10:00:00')`);

    const products = await getActiveProductsForPO();
    const panadol = products.find((p) => p.id === "prod1");

    expect(panadol?.cost_price).toBe(6);
    expect(panadol?.stock_quantity).toBe(150);
  });

  it("returns the most recent purchase cost even when recorded stock is zero", async () => {
    db.run(`INSERT INTO products (id, name, base_unit, bulk_unit, units_per_bulk) VALUES ('prod6', 'Liquid Wash', 'Bottle', 'Carton', 12)`);
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted, created_at) VALUES
      ('b10', 'prod6', 0, 2200, 1, 0, '2026-10-01 10:00:00')`);

    const products = await getActiveProductsForPO();
    const item = products.find((p) => p.id === "prod6");

    expect(item?.cost_price).toBe(2200);
    expect(item?.stock_quantity).toBe(0);
  });

  it("returns 0 stock_quantity for a product with no batches", async () => {
    db.run(`INSERT INTO products (id, name, base_unit, bulk_unit, units_per_bulk) VALUES ('prod2', 'New Item', 'Unit', 'Box', 1)`);

    const products = await getActiveProductsForPO();
    const item = products.find((p) => p.id === "prod2");

    expect(item?.stock_quantity).toBe(0);
  });

  it("returns the product's current selling price, for prefilling the PO review-price popover", async () => {
    db.run(`INSERT INTO products (id, name, base_unit, bulk_unit, units_per_bulk, selling_price) VALUES ('prod4', 'Vitamin C', 'Tablet', 'Bottle', 1, 12.5)`);

    const products = await getActiveProductsForPO();
    const item = products.find((p) => p.id === "prod4");

    expect(item?.selling_price).toBe(12.5);
  });

  it("excludes inactive and soft-deleted batches from both cost average and stock quantity", async () => {
    db.run(`INSERT INTO products (id, name, base_unit, bulk_unit, units_per_bulk) VALUES ('prod3', 'Amoxil', 'Capsule', 'Pack', 10)`);
    db.run(`INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted) VALUES
      ('b3', 'prod3', 100, 4, 1, 0),
      ('b4', 'prod3', 999, 999, 0, 0),
      ('b5', 'prod3', 999, 999, 1, 1)`);

    const products = await getActiveProductsForPO();
    const amoxil = products.find((p) => p.id === "prod3");

    expect(amoxil?.cost_price).toBe(4);
    expect(amoxil?.stock_quantity).toBe(100);
  });

  it("returns reorder_level for products to identify low-stock items", async () => {
    db.run(`INSERT INTO products (id, name, base_unit, bulk_unit, units_per_bulk, reorder_level) VALUES ('prod5', 'Paracetamol', 'Tablet', 'Carton', 100, 15)`);

    const products = await getActiveProductsForPO();
    const item = products.find((p) => p.id === "prod5");

    expect(item?.reorder_level).toBe(15);
  });

  it("returns barcode for products to support barcode and SKU search", async () => {
    db.run(`INSERT INTO products (id, name, base_unit, bulk_unit, units_per_bulk, barcode) VALUES ('prod6', 'Vitamin C', 'Tablet', 'Bottle', 100, '1234567890123')`);

    const products = await getActiveProductsForPO();
    const item = products.find((p) => p.id === "prod6");

    expect(item?.barcode).toBe("1234567890123");
    expect(item?.cost_price).toBe(0);
  });
});
