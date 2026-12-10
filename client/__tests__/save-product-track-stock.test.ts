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
    db.run(
      "DELETE FROM product_addons; DELETE FROM products; DELETE FROM stock_batches; DELETE FROM categories; DELETE FROM stores; DELETE FROM _sync_queue; DELETE FROM audit_logs;",
    );
    db.run("INSERT INTO stores (id, name, store_type) VALUES ('store-rest', 'Bistro', 'restaurant')");
    db.run("INSERT INTO stores (id, name, store_type) VALUES ('store-pharm', 'CarePharm', 'pharmacy')");
    db.run("INSERT INTO products (id, name, selling_price, store_id) VALUES ('p1', 'margherita', 4500, 'store-rest')");
  });

  const addBatch = (id: string, quantity: number, isActive = 1, deleted = 0) =>
    db.run(
      "INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted) VALUES (?, 'p1', ?, 100, ?, ?)",
      [id, quantity, isActive, deleted],
    );

  it("refuses to stop tracking while stock is on hand and leaves the row tracked", async () => {
    addBatch("b1", 5);

    await expect(save.saveProductToLocalDb({ id: "p1", name: "margherita", track_stock: 0 })).rejects.toThrow(
      "An item can only be switched to not counted once no stock is on hand.",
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

  it("persists is_addon = 1 in restaurant stores and clears it to NULL when turned off", async () => {
    const core = await import("@/lib/db/core");
    core.setActiveStoreId("store-rest");

    await save.saveProductToLocalDb({ id: "p1", name: "extra cheese", is_addon: 1 });
    expect(row().is_addon).toBe(1);

    await save.saveProductToLocalDb({ id: "p1", name: "extra cheese", is_addon: null });
    expect(row().is_addon).toBeNull();
  });

  it("coerces is_addon to NULL in non-restaurant stores", async () => {
    const core = await import("@/lib/db/core");
    core.setActiveStoreId("store-pharm");
    db.run("INSERT INTO products (id, name, selling_price, store_id) VALUES ('p2', 'bandage', 200, 'store-pharm')");

    await save.saveProductToLocalDb({ id: "p2", name: "bandage", is_addon: 1 });

    const isAddon = db.exec("SELECT is_addon FROM products WHERE id = 'p2'")[0].values[0][0];
    expect(isAddon).toBeNull();
  });

  it("creates a new product with a pre-generated id and linked add-ons in one transaction", async () => {
    const core = await import("@/lib/db/core");
    core.setActiveStoreId("store-rest");
    db.run("INSERT INTO products (id, name, selling_price, is_addon, is_active, store_id, _deleted) VALUES ('a1', 'extra cheese', 500, 1, 1, 'store-rest', 0)");
    db.run("INSERT INTO products (id, name, selling_price, is_addon, is_active, store_id, _deleted) VALUES ('a2', 'grilled chicken', 1200, 1, 1, 'store-rest', 0)");

    const result = await save.saveProductToLocalDb({
      id: "new-pizza-uuid",
      name: "pepperoni pizza",
      selling_price: 5500,
      is_addon: null,
      addons: [
        { addon_product_id: "a1", price_override: 450, sort_order: 0 },
        { addon_product_id: "a2", price_override: null, sort_order: 1 },
      ],
    });

    expect(result).toEqual({ isEditing: false });
    const created = db.exec("SELECT id, is_addon FROM products WHERE id = 'new-pizza-uuid'")[0]?.values[0];
    expect(created).toEqual(["new-pizza-uuid", null]);

    const links = db.exec(
      "SELECT addon_product_id, price_override, sort_order FROM product_addons WHERE parent_product_id = 'new-pizza-uuid' AND _deleted = 0 ORDER BY sort_order ASC",
    )[0]?.values;
    expect(links).toEqual([
      ["a1", 450, 0],
      ["a2", null, 1],
    ]);
  });

  it("refuses to mark a product as is_addon = 1 while active child add-ons exist and rolls back", async () => {
    const core = await import("@/lib/db/core");
    core.setActiveStoreId("store-rest");
    db.run("INSERT INTO products (id, name, selling_price, is_addon, is_active, store_id, _deleted) VALUES ('a1', 'extra cheese', 500, 1, 1, 'store-rest', 0)");
    db.run(
      "INSERT INTO product_addons (id, store_id, parent_product_id, addon_product_id, price_override, sort_order, _deleted) VALUES ('pa-1', 'store-rest', 'p1', 'a1', NULL, 0, 0)",
    );

    await expect(
      save.saveProductToLocalDb({ id: "p1", name: "renamed pizza", is_addon: 1 }),
    ).rejects.toThrow(save.AddonConflictError);

    const stored = db.exec("SELECT name, is_addon FROM products WHERE id = 'p1'")[0].values[0];
    expect(stored).toEqual(["margherita", null]);
    expect(db.exec("SELECT COUNT(*) FROM _sync_queue")[0].values[0][0]).toBe(0);
  });

  it("allows fashion and other non-pharmacy stores to save track_stock = 0 and default_cost_price (null, 0, positive)", async () => {
    const core = await import("@/lib/db/core");
    db.run("INSERT INTO stores (id, name, store_type) VALUES ('store-fashion', 'Atelier', 'fashion')");
    core.setActiveStoreId("store-fashion");
    db.run("INSERT INTO products (id, name, selling_price, store_id) VALUES ('senator', 'Senator Outfit', 45000, 'store-fashion')");

    await save.saveProductToLocalDb({ id: "senator", name: "Senator Outfit", track_stock: 0, default_cost_price: 28000 });
    expect(db.exec("SELECT track_stock, default_cost_price FROM products WHERE id = 'senator'")[0].values).toEqual([[0, 28000]]);

    await save.saveProductToLocalDb({ id: "senator", name: "Senator Outfit", track_stock: 0, default_cost_price: 0 });
    expect(db.exec("SELECT track_stock, default_cost_price FROM products WHERE id = 'senator'")[0].values).toEqual([[0, 0]]);

    await save.saveProductToLocalDb({ id: "senator", name: "Senator Outfit", track_stock: 0, default_cost_price: null });
    expect(db.exec("SELECT track_stock, default_cost_price FROM products WHERE id = 'senator'")[0].values).toEqual([[0, null]]);
  });

  it("refuses disabling stock tracking when positive active stock exists in fashion stores", async () => {
    const core = await import("@/lib/db/core");
    db.run("INSERT INTO stores (id, name, store_type) VALUES ('store-fashion', 'Atelier', 'fashion')");
    core.setActiveStoreId("store-fashion");
    db.run("INSERT INTO products (id, name, selling_price, store_id) VALUES ('dress', 'Silk Dress', 30000, 'store-fashion')");
    db.run("INSERT INTO stock_batches (id, product_id, quantity, cost_price, is_active, _deleted) VALUES ('bd1', 'dress', 3, 15000, 1, 0)");

    await expect(
      save.saveProductToLocalDb({ id: "dress", name: "Silk Dress", track_stock: 0 }),
    ).rejects.toThrow("An item can only be switched to not counted once no stock is on hand.");
    expect(db.exec("SELECT track_stock FROM products WHERE id = 'dress'")[0].values).toEqual([[null]]);
  });

  it("coerces track_stock = 0 to NULL when saving inside a pharmacy store", async () => {
    const core = await import("@/lib/db/core");
    core.setActiveStoreId("store-pharm");
    db.run("INSERT INTO products (id, name, selling_price, store_id) VALUES ('p2', 'paracetamol', 500, 'store-pharm')");

    await save.saveProductToLocalDb({ id: "p2", name: "paracetamol", track_stock: 0 });
    expect(db.exec("SELECT track_stock FROM products WHERE id = 'p2'")[0].values).toEqual([[null]]);
  });

  it("allows marking a product as is_addon = 1 when linked add-ons are explicitly cleared in the same save", async () => {
    const core = await import("@/lib/db/core");
    core.setActiveStoreId("store-rest");
    db.run("INSERT INTO products (id, name, selling_price, is_addon, is_active, store_id, _deleted) VALUES ('a1', 'extra cheese', 500, 1, 1, 'store-rest', 0)");
    db.run(
      "INSERT INTO product_addons (id, store_id, parent_product_id, addon_product_id, price_override, sort_order, _deleted) VALUES ('pa-1', 'store-rest', 'p1', 'a1', NULL, 0, 0)",
    );

    await save.saveProductToLocalDb({
      id: "p1",
      name: "margherita",
      is_addon: 1,
      addons: [],
    });

    expect(row().is_addon).toBe(1);
    const activeLinks = db.exec(
      "SELECT COUNT(*) FROM product_addons WHERE parent_product_id = 'p1' AND _deleted = 0",
    )[0].values[0][0];
    expect(activeLinks).toBe(0);
  });
});
