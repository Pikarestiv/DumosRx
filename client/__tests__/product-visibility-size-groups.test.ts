import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("till listing counts with size groups and controlled products", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let visibility: typeof import("@/lib/db/queries/product-visibility");

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    visibility = await import("@/lib/db/queries/product-visibility");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`DELETE FROM products; DELETE FROM _sync_queue; DELETE FROM audit_logs;`);
    core.setActiveStoreId("store-1");
  });

  function seed(id: string, showOnline: number, group: string | null = null, controlled = 0, storeId = "store-1", deleted = 0, isAddon: number | null = 0) {
    db.run(
      `INSERT INTO products (id, name, selling_price, show_online, variant_group, is_controlled, is_addon, store_id, _deleted)
       VALUES (?, ?, 100, ?, ?, ?, ?, ?, ?)`,
      [id, id, showOnline, group, controlled, isAddon, storeId, deleted],
    );
  }

  const seedMenu = (showOnline: number) => {
    seed("a-small", showOnline, "margherita");
    seed("a-medium", showOnline, "margherita");
    seed("a-large", showOnline, "margherita");
    seed("b-cola", showOnline);
    seed("c-water", showOnline);
  };

  const listedIds = () =>
    db.exec(`SELECT id FROM products WHERE show_online = 1 ORDER BY id`)[0]?.values.map((row) => row[0]) ?? [];

  it("counts a listed size group as one slot", async () => {
    seedMenu(1);

    expect(await visibility.countListedProducts()).toBe(3);
    expect((await visibility.previewBulkListing()).listed).toBe(3);
  });

  it("counts groups per store, and leaves out deleted members", async () => {
    seedMenu(1);
    seed("other-store-size", 1, "margherita", 0, "store-2");
    seed("other-store-group", 1, "pepperoni", 0, "store-2");
    seed("deleted-size", 1, "hawaiian", 0, "store-1", 1);

    expect(await visibility.countListedProducts()).toBe(3);
  });

  it("previews the slots a whole-store listing needs", async () => {
    seedMenu(0);

    expect(await visibility.previewBulkListing()).toEqual({ toList: 3, controlled: 0, listed: 0 });
  });

  it("lists a whole group or none of it at the cap, reporting rows", async () => {
    seedMenu(0);

    expect(await visibility.setProductsShowOnline(true, 2)).toEqual({ changed: 4, skippedCap: 1, skippedControlled: 0 });
    expect(listedIds()).toEqual(["a-large", "a-medium", "a-small", "b-cola"]);
    expect(await visibility.countListedProducts()).toBe(2);
  });

  it("skips a whole group that does not fit", async () => {
    seed("a-cola", 0);
    seed("b-small", 0, "margherita");
    seed("b-large", 0, "margherita");

    expect(await visibility.setProductsShowOnline(true, 1)).toEqual({ changed: 1, skippedCap: 2, skippedControlled: 0 });
    expect(listedIds()).toEqual(["a-cola"]);
  });

  it("a new size joining an already listed group takes no slot", async () => {
    seed("a-small", 1, "margherita");
    seed("a-xl", 0, "margherita");
    seed("b-cola", 0);

    expect(await visibility.setProductsShowOnline(true, 0)).toEqual({ changed: 1, skippedCap: 1, skippedControlled: 0 });
    expect(listedIds()).toEqual(["a-small", "a-xl"]);
  });

  it("A-441: a listed controlled product is not counted", async () => {
    seed("cola", 1);
    seed("tramadol", 1, null, 1);

    expect(await visibility.countListedProducts()).toBe(1);
    expect((await visibility.previewBulkListing()).listed).toBe(1);
  });

  it("A-441: a controlled row sharing a group key does not add a slot, and a controlled-only group counts zero", async () => {
    seed("syrup-small", 1, "cough syrup");
    seed("syrup-large", 1, "cough syrup");
    seed("syrup-codeine", 1, "cough syrup", 1);
    seed("codeine-only", 1, "codeine", 1);

    expect(await visibility.countListedProducts()).toBe(1);
    expect((await visibility.previewBulkListing()).listed).toBe(1);
  });

  it("excludes add-on products (is_addon = 1) from listed count, bulk preview, and bulk publish", async () => {
    seed("pizza", 1, null, 0, "store-1", 0, null);
    seed("extra-cheese", 1, null, 0, "store-1", 0, 1);
    seed("hidden-sauce", 0, null, 0, "store-1", 0, 1);
    seed("hidden-controlled", 0, null, 1, "store-1", 0, 0);
    seed("hidden-burger", 0, null, 0, "store-1", 0, 0);

    expect(await visibility.countListedProducts()).toBe(1);
    expect(await visibility.previewBulkListing()).toEqual({
      toList: 1,
      controlled: 1,
      listed: 1,
    });

    expect(await visibility.setProductsShowOnline(true, 2)).toEqual({
      changed: 1,
      skippedCap: 0,
      skippedControlled: 1,
    });
    expect(listedIds()).toEqual(["extra-cheese", "hidden-burger", "pizza"]);
  });
});
