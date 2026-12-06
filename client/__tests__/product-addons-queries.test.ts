import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { renderHook } from "@testing-library/react";
import { usePOSProductFilter } from "@/lib/hooks/use-pos-product-filter";
import type { POSProduct } from "@/lib/types/product";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("product-addons queries and POS grid filtering", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let queries: typeof import("@/lib/db/queries/product-addons");

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    queries = await import("@/lib/db/queries/product-addons");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`DELETE FROM product_addons; DELETE FROM stock_batches; DELETE FROM products; DELETE FROM categories; DELETE FROM _sync_queue; DELETE FROM audit_logs;`);
    core.setActiveStoreId("store-1");
  });

  function insertProduct(id: string, name: string, price: number, isAddon = 0, categoryId: string | null = "cat-mains", deleted = 0) {
    db.run(
      `INSERT INTO products (id, name, selling_price, is_addon, category_id, store_id, track_stock, is_available, is_active, _deleted)
       VALUES (?, ?, ?, ?, ?, 'store-1', 0, 1, 1, ?)`,
      [id, name, price, isAddon, categoryId, deleted],
    );
  }

  it("saveProductAddonsForParent upserts idempotently, soft-deletes removed links, and reactivates deleted pairs without duplicates", async () => {
    insertProduct("pizza", "Chicken Pizza", 4500, 0);
    insertProduct("cheese", "Extra Cheese", 700, 1);
    insertProduct("garlic", "Garlic Sauce", 300, 1);

    await queries.saveProductAddonsForParent("pizza", [
      { addon_product_id: "cheese", price_override: 500, sort_order: 0 },
      { addon_product_id: "garlic", price_override: null, sort_order: 1 },
    ]);

    const first = await queries.getAddonsForParent("pizza");
    expect(first.map((a) => ({ id: a.addon_product_id, eff: a.effective_price, sort: a.sort_order }))).toEqual([
      { id: "cheese", eff: 500, sort: 0 },
      { id: "garlic", eff: 300, sort: 1 },
    ]);
    const originalCheeseLinkId = first[0].id;

    // Repeated save updates override in place with zero duplicate rows.
    await queries.saveProductAddonsForParent("pizza", [
      { addon_product_id: "cheese", price_override: 600, sort_order: 0 },
    ]);

    const allRowsAfterRemoval = db.exec(`SELECT id, addon_product_id, price_override, _deleted FROM product_addons WHERE parent_product_id = 'pizza' ORDER BY addon_product_id`)[0].values;
    expect(allRowsAfterRemoval).toEqual([
      [originalCheeseLinkId, "cheese", 600, 0],
      [first[1].id, "garlic", null, 1],
    ]);

    // Re-adding garlic reactivates the existing row cleanly under UNIQUE(parent_product_id, addon_product_id).
    await queries.saveProductAddonsForParent("pizza", [
      { addon_product_id: "cheese", price_override: 600, sort_order: 0 },
      { addon_product_id: "garlic", price_override: 250, sort_order: 1 },
    ]);

    const allRowsAfterReactivate = db.exec(`SELECT id, addon_product_id, price_override, _deleted FROM product_addons WHERE parent_product_id = 'pizza' ORDER BY addon_product_id`)[0].values;
    expect(allRowsAfterReactivate).toEqual([
      [originalCheeseLinkId, "cheese", 600, 0],
      [first[1].id, "garlic", 250, 0],
    ]);
  });

  it("copyAddonsToCategory applies add-ons idempotently to non-addon items in the category and skips add-on items", async () => {
    insertProduct("pizza", "Pizza", 4500, 0, "cat-mains");
    insertProduct("burger", "Burger", 3500, 0, "cat-mains");
    insertProduct("sides-drink", "Coke", 500, 0, "cat-drinks");
    insertProduct("cheese", "Extra Cheese", 700, 1, "cat-mains");
    insertProduct("sauce", "Pepper Sauce", 200, 1, "cat-addons");

    await queries.saveProductAddonsForParent("pizza", [
      { addon_product_id: "cheese", price_override: 500, sort_order: 0 },
      { addon_product_id: "sauce", price_override: null, sort_order: 1 },
    ]);

    const updated = await queries.copyAddonsToCategory("pizza", "cat-mains");
    expect(updated).toBe(1);

    // Repeating copyAddonsToCategory keeps exact single link rows without duplicating.
    await queries.copyAddonsToCategory("pizza", "cat-mains");

    const burgerLinks = await queries.getAddonsForParent("burger");
    expect(burgerLinks.map((a) => a.addon_product_id)).toEqual(["cheese", "sauce"]);
    expect(await queries.getAddonsForParent("cheese")).toEqual([]);
    expect(await queries.getAddonsForParent("sides-drink")).toEqual([]);

    const totalBurgerRows = db.exec(`SELECT COUNT(*) FROM product_addons WHERE parent_product_id = 'burger'`)[0].values[0][0];
    expect(totalBurgerRows).toBe(2);
  });

  it("usePOSProductFilter excludes is_addon products from the standalone POS grid and category chips", () => {
    const posProducts: POSProduct[] = [
      { id: "p1", name: "Chicken Pizza", generic_name: "", strength: "Large", unit_price: 4500, stock: 10, category_name: "Mains", is_addon: false },
      { id: "p2", name: "Extra Cheese", generic_name: "", strength: "", unit_price: 500, stock: 20, category_name: "Extras", is_addon: true },
    ];

    const { result } = renderHook(() => usePOSProductFilter(posProducts, "Cheese", "all"));
    expect(result.current.categories).toEqual(["Mains"]);
    expect(result.current.filteredProducts).toEqual([]);

    const { result: allResult } = renderHook(() => usePOSProductFilter(posProducts, "", "all"));
    expect(allResult.current.filteredProducts.map((p) => p.id)).toEqual(["p1"]);
  });

  it("exposes is_addon = 1 rows in add-on queries even when is_active = 0 (A-440)", async () => {
    insertProduct("pizza", "Chicken Pizza", 4500, 0);
    db.run(
      `INSERT INTO products (id, name, selling_price, is_addon, category_id, store_id, track_stock, is_available, is_active, _deleted)
       VALUES ('legacy-cheese', 'Extra Cheese', 500, 1, 'cat-addons', 'store-1', 0, 1, 0, 0)`,
    );
    await queries.saveProductAddonsForParent("pizza", [
      { addon_product_id: "legacy-cheese", price_override: 450, sort_order: 0 },
    ]);

    expect((await queries.getAddonsForParent("pizza")).map((a) => a.addon_product_id)).toEqual(["legacy-cheese"]);
    expect((await queries.getAllActiveAddonLinksForStore())["pizza"]?.map((a) => a.addon_product_id)).toEqual(["legacy-cheese"]);
    expect((await queries.getAvailableAddonProducts()).map((a) => a.id)).toEqual(["legacy-cheese"]);
  });

  it("preserves _deleted: 0 for product_addons revivals in push-request and remaps id_map.product_addons in push-response", async () => {
    const { mapBatchPayloads } = await import("@/lib/db/sync-engine/push-request");
    const { applyDuplicateNameIdMap } = await import("@/lib/db/sync-engine/push-response");

    const mapped = await mapBatchPayloads([
      {
        id: 1,
        table_name: "product_addons",
        operation: "UPDATE",
        record_id: "pa-1",
        payload: JSON.stringify({ id: "pa-1", price_override: 400, _deleted: 0, _version: 1 }),
        created_at: new Date().toISOString(),
        retry_count: 0,
      },
      {
        id: 2,
        table_name: "products",
        operation: "UPDATE",
        record_id: "p-1",
        payload: JSON.stringify({ id: "p-1", name: "Burger", _deleted: 0, _version: 1 }),
        created_at: new Date().toISOString(),
        retry_count: 0,
      },
    ]);

    expect((mapped[0].payload as Record<string, unknown>)._deleted).toBe(0);
    expect(" _deleted" in mapped[1].payload || "_deleted" in (mapped[1].payload as Record<string, unknown>)).toBe(false);

    db.run(
      `INSERT INTO products (id, name, selling_price, is_addon, store_id, _deleted) VALUES ('p1', 'Pizza', 4500, 0, 'store-1', 0), ('a1', 'Cheese', 500, 1, 'store-1', 0)`,
    );
    db.run(
      `INSERT INTO product_addons (id, store_id, parent_product_id, addon_product_id, _deleted) VALUES ('local-pa', 'store-1', 'p1', 'a1', 0)`,
    );
    db.run(
      `INSERT INTO _sync_queue (table_name, operation, record_id, payload, created_at) VALUES ('product_addons', 'UPDATE', 'local-pa', '{"id":"local-pa"}', datetime('now'))`,
    );

    await applyDuplicateNameIdMap({ product_addons: { "local-pa": "server-pa" } });

    expect(db.exec("SELECT id FROM product_addons")[0].values).toEqual([["server-pa"]]);
    expect(db.exec("SELECT record_id FROM _sync_queue WHERE table_name = 'product_addons'")[0].values).toEqual([["server-pa"]]);
  });
});
