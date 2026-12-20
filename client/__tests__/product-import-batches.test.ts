import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("importProductRows repeated names in one file", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let importProductRows: typeof import("@/lib/db/queries/product-import").importProductRows;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ importProductRows } = await import("@/lib/db/queries/product-import"));

    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`
      DELETE FROM products; DELETE FROM categories; DELETE FROM suppliers;
      DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM _sync_queue;
    `);
  });

  const batchesFor = (name: string) =>
    db.exec(
      `SELECT sb.expiry_date, sb.cost_price, SUM(sm.quantity)
       FROM stock_batches sb
       JOIN products p ON p.id = sb.product_id
       JOIN stock_movements sm ON sm.stock_batch_id = sb.id
       WHERE p.name = '${name}' GROUP BY sb.id ORDER BY sb.expiry_date`,
    )[0]?.values;

  it("keeps one product and gives every repeated row its own batch with its own expiry", async () => {
    const result = await importProductRows([
      { name: "Dettol 75ML", category: "Household", sellingPrice: 2000, costPrice: 1800, quantity: 6, expiryDate: "2029-10-26" },
      { name: "DETTOL 75ML", category: "household", sellingPrice: 2000, costPrice: 1800, quantity: 10, expiryDate: "2029-07-26" },
      { name: "Dettol 75ml", category: "Household", sellingPrice: 2000, costPrice: 1800, quantity: 1, expiryDate: "2028-03-01" },
    ]);

    expect(result.created).toBe(1);
    expect(result.additionalBatches).toBe(2);
    expect(db.exec("SELECT COUNT(*) FROM products")[0].values[0][0]).toBe(1);
    expect(batchesFor("dettol 75ml")).toEqual([
      ["2028-03-01", 1800, 1],
      ["2029-07-26", 1800, 10],
      ["2029-10-26", 1800, 6],
    ]);
  });

  it("does not merge the same name in different categories", async () => {
    await importProductRows([
      { name: "Gold Skin", category: "Soap", sellingPrice: 1500, quantity: 2 },
      { name: "Gold Skin", category: "Cream", sellingPrice: 1000, quantity: 1 },
    ]);

    expect(db.exec("SELECT COUNT(*) FROM products")[0].values[0][0]).toBe(2);
  });

  it("ties repeated rows together by barcode even when the names differ", async () => {
    const result = await importProductRows([
      { name: "Item A", barcode: "999", sellingPrice: 500, quantity: 3 },
      { name: "Item A (new stock)", barcode: "999", sellingPrice: 500, quantity: 4 },
    ]);

    expect(result.additionalBatches).toBe(1);
    expect(db.exec("SELECT COUNT(*) FROM products")[0].values[0][0]).toBe(1);
    expect(db.exec("SELECT COUNT(*) FROM stock_batches")[0].values[0][0]).toBe(2);
  });

  it("adds a batch for a repeated row even when the first row carried no quantity", async () => {
    await importProductRows([
      { name: "Late Stock", sellingPrice: 500 },
      { name: "Late Stock", sellingPrice: 500, quantity: 5, expiryDate: "2030-01-01" },
    ]);

    expect(db.exec("SELECT COUNT(*) FROM products")[0].values[0][0]).toBe(1);
    expect(batchesFor("late stock")).toEqual([["2030-01-01", null, 5]]);
  });
});
