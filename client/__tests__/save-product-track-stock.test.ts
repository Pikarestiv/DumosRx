import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("saving a product's stock tracking and size group", () => {
  let db: Database;
  let save: typeof import("@/lib/hooks/use-save-product-mutation");

  const row = () => {
    const { columns, values } = db.exec("SELECT track_stock, variant_group, is_addon FROM products WHERE id = 'p1'")[0];
    return Object.fromEntries(columns.map((c, i) => [c, values[0][i]]));
  };

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    save = await import("@/lib/hooks/use-save-product-mutation");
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
    db.run("DELETE FROM products; DELETE FROM stock_batches; DELETE FROM categories; DELETE FROM _sync_queue; DELETE FROM audit_logs;");
    db.run("INSERT INTO products (id, name, selling_price) VALUES ('p1', 'margherita', 4500)");
  });

  const addBatch = (id: string, quantity: number, isActive = 1, deleted = 0) =>
    db.run(
      "INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted) VALUES (?, 'p1', ?, 100, ?, ?)",
      [id, quantity, isActive, deleted],
    );

  it("refuses to stop tracking while stock is on hand and leaves the row tracked", async () => {
    addBatch("b1", 5);

    await expect(save.saveProductToLocalDb({ id: "p1", name: "margherita", track_stock: 0 })).rejects.toThrow(
      "Stock tracking can only be turned off when no stock is on hand.",
    );
    expect(row().track_stock).toBeNull();
    expect(db.exec("SELECT COUNT(*) FROM _sync_queue")[0].values[0][0]).toBe(0);
  });

  it("allows it at zero stock, ignoring inactive and deleted batches", async () => {
    addBatch("b1", 0);
    addBatch("b2", 4, 0, 0);
    addBatch("b3", 7, 1, 1);

    await save.saveProductToLocalDb({ id: "p1", name: "margherita", track_stock: 0 });

    expect(row().track_stock).toBe(0);
  });

  it("does not block an already untracked product holding a phantom batch", async () => {
    db.run("UPDATE products SET track_stock = 0 WHERE id = 'p1'");
    addBatch("b1", 3);

    await save.saveProductToLocalDb({ id: "p1", name: "margherita", track_stock: 0, selling_price: 5000 });

    expect(row().track_stock).toBe(0);
  });

  it("switching back to tracked leaves stock at zero", async () => {
    db.run("UPDATE products SET track_stock = 0 WHERE id = 'p1'");

    await save.saveProductToLocalDb({ id: "p1", name: "margherita", track_stock: null });

    expect(row().track_stock).toBeNull();
    expect(db.exec("SELECT COUNT(*) FROM stock_batches")[0].values[0][0]).toBe(0);
  });

  it.each([
    ["  Margherita ", "margherita"],
    ["", null],
    ["   ", null],
    [null, null],
  ])("normalises the size group key %j to %j", async (input, expected) => {
    await save.saveProductToLocalDb({ id: "p1", name: "margherita", variant_group: input });

    expect(row().variant_group).toBe(expected);
  });

  it("normalises the size group on a new product too", async () => {
    db.run("DELETE FROM products");

    await save.saveProductToLocalDb({ id: undefined, name: "margherita", variant_group: " PIZZA " });

    expect(db.exec("SELECT variant_group FROM products")[0].values).toEqual([["pizza"]]);
  });

  it("never writes is_addon", async () => {
    await save.saveProductToLocalDb({ id: "p1", name: "margherita", is_addon: 1 });

    expect(row().is_addon).toBeNull();
  });
});
