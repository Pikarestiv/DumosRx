import { describe, it, expect, vi, beforeEach } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

function columnsOf(db: Database, table: string): string[] {
  const result = db.exec(`PRAGMA table_info(${table})`);
  return result[0].values.map((row) => String(row[1]));
}

describe("menu-item columns migration", () => {
  beforeEach(() => {
    window.localStorage.setItem("dumosrx_cleared_legacy_v2", "true");
  });

  it("adds the menu-item columns to a legacy database", async () => {
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    const db = new SQL.Database();
    db.run(`
      CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT NOT NULL, strength TEXT, show_online INTEGER DEFAULT 1);
      CREATE TABLE sale_items (id TEXT PRIMARY KEY, sale_id TEXT NOT NULL, product_id TEXT NOT NULL,
        quantity INTEGER NOT NULL, unit_price REAL NOT NULL, cost_price REAL DEFAULT 0, total_price REAL NOT NULL);
      CREATE TABLE return_items (id TEXT PRIMARY KEY, return_id TEXT NOT NULL, product_id TEXT NOT NULL,
        quantity INTEGER NOT NULL, unit_price REAL NOT NULL, subtotal REAL NOT NULL);
      INSERT INTO products (id, name) VALUES ('p1', 'chicken pizza');
      INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price) VALUES ('si1', 's1', 'p1', 1, 10, 10);
      INSERT INTO return_items (id, return_id, product_id, quantity, unit_price, subtotal) VALUES ('ri1', 'r1', 'p1', 1, 10, 10);
    `);
    const { runSchemaMigrations, makeSqlJsAdapter, STORE_SCOPED_TABLES } = await import("@/lib/db/schema-migrations");

    await runSchemaMigrations(makeSqlJsAdapter(db));
    await runSchemaMigrations(makeSqlJsAdapter(db));

    expect(STORE_SCOPED_TABLES).toContain("product_addons");
    expect(columnsOf(db, "products")).toEqual(
      expect.arrayContaining(["track_stock", "is_available", "variant_group", "is_addon", "default_cost_price"]),
    );
    expect(columnsOf(db, "sale_items")).toEqual(
      expect.arrayContaining(["product_name", "parent_line_id"]),
    );
    expect(columnsOf(db, "return_items")).toContain("sale_item_id");
    expect(columnsOf(db, "product_addons")).toEqual(
      expect.arrayContaining(["id", "store_id", "parent_product_id", "addon_product_id", "price_override", "sort_order", "_deleted"]),
    );
    expect(columnsOf(db, "product_addons")).not.toContain("deleted_at");

    expect(db.exec("SELECT track_stock, is_available, variant_group, is_addon, default_cost_price FROM products WHERE id = 'p1'")[0].values)
      .toEqual([[null, null, null, null, null]]);
    expect(db.exec("SELECT product_name, parent_line_id FROM sale_items WHERE id = 'si1'")[0].values).toEqual([[null, null]]);
    expect(db.exec("SELECT sale_item_id FROM return_items WHERE id = 'ri1'")[0].values).toEqual([[null]]);

    const indexes = db.exec("SELECT name FROM sqlite_master WHERE type = 'index'")[0].values.map((r) => String(r[0]));
    expect(indexes).toEqual(
      expect.arrayContaining([
        "idx_product_addons_parent",
        "idx_product_addons_addon",
        "idx_sale_items_parent_line",
        "idx_return_items_sale_item",
      ]),
    );

    db.run(
      "INSERT INTO product_addons (id, parent_product_id, addon_product_id) VALUES ('pa1', 'p1', 'a1')",
    );
    expect(() =>
      db.run("INSERT INTO product_addons (id, parent_product_id, addon_product_id) VALUES ('pa2', 'p1', 'a1')"),
    ).toThrow();
  });

  it("creates the columns on a fresh database without defaults", async () => {
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    const db = new SQL.Database();
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    db.run(SCHEMA_SQL);
    db.run("INSERT INTO products (id, name) VALUES ('p1', 'chicken pizza')");

    expect(db.exec("SELECT track_stock, is_available, variant_group, is_addon, default_cost_price FROM products")[0].values)
      .toEqual([[null, null, null, null, null]]);
    expect(columnsOf(db, "sale_items")).toEqual(
      expect.arrayContaining(["product_name", "parent_line_id"]),
    );
    expect(columnsOf(db, "return_items")).toContain("sale_item_id");
    expect(columnsOf(db, "product_addons")).toEqual(
      expect.arrayContaining(["id", "store_id", "parent_product_id", "addon_product_id", "price_override", "sort_order", "_deleted"]),
    );
    expect(columnsOf(db, "product_addons")).not.toContain("deleted_at");

    db.run(
      "INSERT INTO product_addons (id, parent_product_id, addon_product_id) VALUES ('pa1', 'p1', 'a1')",
    );
    expect(() =>
      db.run("INSERT INTO product_addons (id, parent_product_id, addon_product_id) VALUES ('pa2', 'p1', 'a1')"),
    ).toThrow();
  });
});
