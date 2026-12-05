import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("a transferred product's destination row", () => {
  let db: Database;
  let dest: typeof import("@/lib/db/queries/stock-transfer-dest-product");

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    dest = await import("@/lib/db/queries/stock-transfer-dest-product");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    db.run("ALTER TABLE products ADD COLUMN store_id TEXT");
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run("DELETE FROM products");
    db.run(
      `INSERT INTO products (id, name, strength, selling_price, store_id, variant_group, track_stock, is_available)
       VALUES ('p1', 'chicken pizza', 'Medium', 4500, 'store-a', 'margherita', 0, 0)`,
    );
  });

  it("keeps the size group and starts tracked and available", async () => {
    const source = await dest.getSourceProduct("p1", "store-a");
    const newId = await dest.createDestProduct(source!, "store-b");

    const row = db.exec(
      `SELECT store_id, variant_group, track_stock, is_available FROM products WHERE id = '${newId}'`,
    )[0].values[0];
    expect(row).toEqual(["store-b", "margherita", null, null]);
  });

  it("leaves the size group empty when the source has none", async () => {
    db.run("UPDATE products SET variant_group = NULL WHERE id = 'p1'");
    const source = await dest.getSourceProduct("p1", "store-a");
    const newId = await dest.createDestProduct(source!, "store-b");

    expect(db.exec(`SELECT variant_group FROM products WHERE id = '${newId}'`)[0].values[0][0]).toBeNull();
  });
});
