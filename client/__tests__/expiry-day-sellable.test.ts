import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
  del: vi.fn(() => Promise.resolve(undefined)),
}));

const STORE = "store1";
const ORIGINAL_TZ = process.env.TZ;
const EXPIRY = "2026-12-30";
const MOMENTS: Array<[string, number, number, number, number]> = [
  ["Africa/Lagos", 30, 0, 30, 0],
  ["Africa/Lagos", 30, 23, 30, 0],
  ["America/New_York", 30, 0, 30, 0],
  ["America/New_York", 30, 12, 0, 0],
  ["America/New_York", 30, 23, 30, 0],
  ["Pacific/Auckland", 30, 0, 30, 0],
  ["Pacific/Auckland", 30, 23, 30, 0],
];
const NEXT_DAY: Array<[string, number, number, number, number]> = [
  ["Africa/Lagos", 31, 0, 0, 1],
  ["America/New_York", 31, 0, 0, 1],
  ["Pacific/Auckland", 31, 0, 0, 1],
];
const label = ([zone, day, h, m, s]: [string, number, number, number, number]) =>
  `${zone} 2026-12-${day} ${[h, m, s].map((n) => String(n).padStart(2, "0")).join(":")}`;

describe("a batch expiring today is sellable all day and expired from the next local day (A-574)", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let attention: typeof import("@/lib/db/queries/stock-attention");
  let products: typeof import("@/lib/db/queries/products");
  let inventory: typeof import("@/lib/db/queries/inventory");
  let catalog: typeof import("@/components/products/catalog-status");
  let transformProduct: typeof import("@/components/products/types").transformProduct;
  let validateDemandIncrease: typeof import("@/lib/hooks/pos-cart-helpers").validateDemandIncrease;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    attention = await import("@/lib/db/queries/stock-attention");
    products = await import("@/lib/db/queries/products");
    inventory = await import("@/lib/db/queries/inventory");
    catalog = await import("@/components/products/catalog-status");
    ({ transformProduct } = await import("@/components/products/types"));
    ({ validateDemandIncrease } = await import("@/lib/hooks/pos-cart-helpers"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    core.setActiveStoreId(STORE);
    db.run(
      `DELETE FROM products; DELETE FROM stock_batches; DELETE FROM sales; DELETE FROM sale_items; DELETE FROM sale_item_batches;
       DELETE FROM stock_movements; DELETE FROM product_addons; DELETE FROM _sync_queue; DELETE FROM audit_logs;`,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = ORIGINAL_TZ;
  });

  const at = ([zone, day, h, m, s]: [string, number, number, number, number]) => {
    process.env.TZ = zone;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, day, h, m, s));
  };

  const product = (id: string, reorder = 5) =>
    db.run("INSERT INTO products (id, name, reorder_level, store_id, _deleted) VALUES (?, ?, ?, ?, 0)", [id, `name ${id}`, reorder, STORE]);

  const batch = (id: string, productId: string, qty: number, expiry: string | null, createdAt = "2026-01-01T00:00:00.000Z") =>
    db.run(
      "INSERT INTO stock_batches (id, product_id, batch_number, quantity, cost_price, expiry_date, is_active, store_id, _deleted, created_at) VALUES (?, ?, ?, ?, 10, ?, 1, ?, 0, ?)",
      [id, productId, id, qty, expiry, STORE, createdAt],
    );

  const soldRecently = (productId: string) => {
    db.run("INSERT INTO sales (id, transaction_number, subtotal, total_amount, store_id, created_at, _deleted) VALUES (?, ?, 1, 1, ?, ?, 0)", [
      `s-${productId}`,
      `T-${productId}`,
      STORE,
      new Date(Date.now() - 2 * 86_400_000).toISOString(),
    ]);
    db.run("INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price) VALUES (?, ?, ?, 1, 1, 1)", [`si-${productId}`, `s-${productId}`, productId]);
  };

  const ids = (list: { id: string }[]) => list.map((p) => p.id).sort();

  const catalogMatches = async (status: string) => {
    const data = await attention.getStockAttention(90);
    const rows = (await products.getProductsWithDetails()).map(transformProduct);
    const context = { owedByProduct: new Map<string, number>(), duplicateIds: new Set<string>(), attention: attention.stockAttentionIds(data) };
    return rows.filter((p) => catalog.matchesCatalogStatus(p, status, context)).map((p) => p.id).sort();
  };

  const posStock = async (id: string) => (await products.getProductsWithStock()).find((p) => p.id === id)!;

  const addToCart = async (id: string) => {
    const item = await posStock(id);
    return validateDemandIncrease(new Map(), new Map([[id, 1]]), () => item, false, id);
  };

  const seedOnlyTodayBatch = () => {
    product("only-today");
    batch("b-today", "only-today", 10, EXPIRY);
    soldRecently("only-today");
  };

  for (const moment of MOMENTS) {
    it(`${label(moment)}: on hand, expiring, never expired or out of stock, and the POS sells it`, async () => {
      at(moment);
      seedOnlyTodayBatch();

      const data = await attention.getStockAttention(90);
      expect(ids(data.expiring.products)).toEqual(["only-today"]);
      expect(data.expiring.nearestExpiry).toBe(EXPIRY);
      expect(data.expired.products).toEqual([]);
      expect(data.outOfStock.products).toEqual([]);
      expect(data.lowStock.products).toEqual([]);

      expect((await posStock("only-today")).stock).toBe(10);
      expect(await addToCart("only-today")).toEqual({ blocked: false, backorderWarnings: [] });
      expect((await inventory.getBatchesForProduct("only-today")).map((b) => b.id)).toEqual(["b-today"]);
      expect(transformProduct((await products.getProductsWithDetails())[0]).status).toBe("active");
    });
  }

  for (const moment of NEXT_DAY) {
    it(`${label(moment)}: expired, out of stock, and the POS refuses it`, async () => {
      at(moment);
      seedOnlyTodayBatch();

      const data = await attention.getStockAttention(90);
      expect(ids(data.expired.products)).toEqual(["only-today"]);
      expect(data.expiring.products).toEqual([]);
      expect(ids(data.outOfStock.products)).toEqual(["only-today"]);

      expect((await posStock("only-today")).stock).toBe(0);
      expect(await addToCart("only-today")).toEqual({ blocked: true, outOfStock: true, backorderWarnings: [] });
      expect(await inventory.getBatchesForProduct("only-today")).toEqual([]);
      expect(transformProduct((await products.getProductsWithDetails())[0]).status).toBe("expired");
    });
  }

  it("sells today's batch first by FEFO, and the later batch once it has expired", async () => {
    const sellOne = (saleId: string) =>
      inventory.recordSaleItemStock({ saleId, productId: "p", quantity: 1, unitPrice: 100, costPrice: 10, subtotal: 100, cashierId: "u1" });
    const takenFrom = (saleId: string) =>
      db.exec(`SELECT stock_batch_id FROM stock_movements WHERE movement_type = 'sale' AND reference_id = '${saleId}'`)[0]?.values.map((r) => r[0]);
    product("p");
    batch("b-later", "p", 5, "2027-06-01", "2025-01-01T00:00:00.000Z");
    batch("b-today", "p", 5, EXPIRY, "2026-06-01T00:00:00.000Z");

    at(["America/New_York", 30, 23, 30, 0]);
    await sellOne("s-today");
    at(["America/New_York", 31, 0, 0, 1]);
    await sellOne("s-tomorrow");

    expect(takenFrom("s-today")).toEqual(["b-today"]);
    expect(takenFrom("s-tomorrow")).toEqual(["b-later"]);
  });

  it("every other on-hand reader counts today's batch and drops it after midnight", async () => {
    const { getTransferableProducts } = await import("@/lib/db/queries/stock-transfer-history");
    const { getLowStockAlerts } = await import("@/lib/db/queries/inventory-alerts");
    const { fetchLowStockReportData } = await import("@/lib/db/queries/reports-extended");
    const { getAddonsForParent } = await import("@/lib/db/queries/product-addons");
    const readers = async () => ({
      transferable: (await getTransferableProducts(STORE)).map((r) => [r.id, r.available_quantity]),
      lowAlerts: (await getLowStockAlerts()).map((r) => [r.product, r.quantity]),
      lowReport: (await fetchLowStockReportData()).map((r) => [r.Product, r["In Stock"]]),
      addon: (await getAddonsForParent("parent")).map((a) => a.addon_stock),
    });
    product("parent", 0);
    product("sauce", 20);
    db.run("UPDATE products SET track_stock = 0 WHERE id = 'parent'");
    db.run("UPDATE products SET is_addon = 1 WHERE id = 'sauce'");
    db.run("INSERT INTO product_addons (id, store_id, parent_product_id, addon_product_id, sort_order, _deleted) VALUES ('pa1', ?, 'parent', 'sauce', 0, 0)", [STORE]);
    batch("b-sauce", "sauce", 10, EXPIRY);

    at(["Pacific/Auckland", 30, 23, 30, 0]);
    expect(await readers()).toEqual({
      transferable: [["sauce", 10]],
      lowAlerts: [["name sauce", 10]],
      lowReport: [["name sauce", 10]],
      addon: [10],
    });

    at(["Pacific/Auckland", 31, 0, 0, 1]);
    expect(await readers()).toEqual({
      transferable: [],
      lowAlerts: [["name sauce", 0]],
      lowReport: [["name sauce", 0]],
      addon: [0],
    });
  });

  for (const moment of [MOMENTS[4], NEXT_DAY[1]]) {
    it(`${label(moment)}: each catalog filter opens exactly the products it counts`, async () => {
      at(moment);
      seedOnlyTodayBatch();
      product("expired-yesterday");
      batch("b-y", "expired-yesterday", 4, "2026-12-29");
      product("low", 5);
      batch("b-low", "low", 2, "2027-12-01");
      soldRecently("low");

      const data = await attention.getStockAttention(90);
      for (const [status, counted] of [
        ["expired", data.expired.products],
        ["expiring_soon", data.expiring.products],
        ["sold_out_of_stock", data.outOfStock.products],
        ["sold_low_stock", data.lowStock.products],
      ] as const) {
        expect(await catalogMatches(status)).toEqual(ids(counted));
      }
    });
  }
});
