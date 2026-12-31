import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
  del: vi.fn(() => Promise.resolve(undefined)),
}));

const STORE = "store1";
const OTHER = "store2";
const ORIGINAL_TZ = process.env.TZ;

describe("shared expired / expiring / out / low definition", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let attention: typeof import("@/lib/db/queries/stock-attention");
  let stats: typeof import("@/lib/db/queries/inventory-stats");
  let products: typeof import("@/lib/db/queries/products");
  let catalog: typeof import("@/components/products/catalog-status");
  let transformProduct: typeof import("@/components/products/types").transformProduct;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    attention = await import("@/lib/db/queries/stock-attention");
    stats = await import("@/lib/db/queries/inventory-stats");
    products = await import("@/lib/db/queries/products");
    catalog = await import("@/components/products/catalog-status");
    ({ transformProduct } = await import("@/components/products/types"));
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    process.env.TZ = "America/New_York";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-30T02:00:00Z"));
    core.setActiveStoreId(STORE);
    db.run("DELETE FROM products; DELETE FROM stock_batches; DELETE FROM sales; DELETE FROM sale_items;");
  });

  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = ORIGINAL_TZ;
  });

  const product = (id: string, reorder = 0, store = STORE) =>
    db.run("INSERT INTO products (id, name, reorder_level, store_id, _deleted) VALUES (?, ?, ?, ?, 0)", [id, `name ${id}`, reorder, store]);

  const batch = (id: string, productId: string, qty: number, expiry: string | null, opts: { active?: number; store?: string; cost?: number } = {}) =>
    db.run(
      "INSERT INTO stock_batches (id, product_id, batch_number, quantity, cost_price, expiry_date, is_active, store_id, _deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)",
      [id, productId, id, qty, opts.cost ?? 10, expiry, opts.active ?? 1, opts.store ?? STORE],
    );

  const sold = (saleId: string, productId: string, createdAt = "2026-12-20T10:00:00.000Z", store = STORE) => {
    db.run(
      "INSERT INTO sales (id, transaction_number, subtotal, total_amount, store_id, created_at, _deleted) VALUES (?, ?, 1, 1, ?, ?, 0)",
      [saleId, `T-${saleId}`, store, createdAt],
    );
    db.run("INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price) VALUES (?, ?, ?, 1, 1, 1)", [`si-${saleId}`, saleId, productId]);
  };

  const ids = (list: { id: string }[]) => list.map((p) => p.id).sort();

  const catalogMatches = async (status: string) => {
    const data = await attention.getStockAttention(90);
    const rows = (await products.getProductsWithDetails()).map(transformProduct);
    const context = { owedByProduct: new Map<string, number>(), duplicateIds: new Set<string>(), attention: attention.stockAttentionIds(data) };
    return rows.filter((p) => catalog.matchesCatalogStatus(p, status, context)).map((p) => p.id).sort();
  };

  it("counts an expired batch only while it is active and still holds stock", async () => {
    product("live");
    batch("b-live", "live", 5, "2026-12-01", { cost: 20 });
    product("empty");
    batch("b-empty", "empty", 0, "2026-12-01");
    product("inactive");
    batch("b-inactive", "inactive", 5, "2026-12-01", { active: 0 });

    const data = await attention.getStockAttention(90);
    const row = await stats.getStockBatchStats(90);

    expect(ids(data.expired.products)).toEqual(["live"]);
    expect(data.expired.batchCount).toBe(1);
    expect(data.expired.value).toBe(100);
    expect(Number(row.expired_count)).toBe(1);
  });

  it("uses today's local date, so a batch dated today is expiring, not expired", async () => {
    product("today");
    batch("b-today", "today", 3, "2026-12-29");
    product("yesterday");
    batch("b-yesterday", "yesterday", 3, "2026-12-28");

    const data = await attention.getStockAttention(90);
    const row = await stats.getStockBatchStats(90);

    expect(ids(data.expired.products)).toEqual(["yesterday"]);
    expect(ids(data.expiring.products)).toEqual(["today"]);
    expect(data.expiring.nearestExpiry).toBe("2026-12-29");
    expect(data.expiring.nearestProduct).toBe("name today");
    expect([Number(row.expired_count), Number(row.expiring_soon_count)]).toEqual([1, 1]);
  });

  it("ends the expiring window at the shop's own warning period", async () => {
    product("inside");
    batch("b-inside", "inside", 3, "2027-01-28");
    product("outside");
    batch("b-outside", "outside", 3, "2027-01-29");
    product("empty");
    batch("b-empty", "empty", 0, "2027-01-10");

    const data = await attention.getStockAttention(30);

    expect(ids(data.expiring.products)).toEqual(["inside"]);
    expect(Number((await stats.getStockBatchStats(30)).expiring_soon_count)).toBe(1);
  });

  it("counts a batch with no expiry date only while it is active and holds stock", async () => {
    product("p");
    batch("b-live", "p", 4, null);
    batch("b-empty", "p", 0, "");
    batch("b-inactive", "p", 4, null, { active: 0 });

    expect(Number((await stats.getStockBatchStats(90)).missing_expiry_count)).toBe(1);
    expect((await products.getProductsWithDetails())[0].missing_expiry_batches).toBe(1);
  });

  it("lists out and low stock only among items sold in the last 30 days", async () => {
    product("out-sold", 5);
    batch("b1", "out-sold", 0, null);
    sold("s1", "out-sold");
    product("low-sold", 5);
    batch("b2", "low-sold", 2, null);
    sold("s2", "low-sold");
    product("out-unsold", 5);
    batch("b3", "out-unsold", 0, null);
    product("out-sold-long-ago", 5);
    sold("s3", "out-sold-long-ago", "2026-11-01T10:00:00.000Z");
    product("out-sold-elsewhere", 5);
    sold("s4", "out-sold-elsewhere", "2026-12-20T10:00:00.000Z", OTHER);
    product("healthy-sold", 5);
    batch("b4", "healthy-sold", 50, null);
    sold("s5", "healthy-sold");
    product("no-reorder-level", 0);
    sold("s6", "no-reorder-level");

    const data = await attention.getStockAttention(90);

    expect(ids(data.outOfStock.products)).toEqual(["out-sold"]);
    expect(ids(data.lowStock.products)).toEqual(["low-sold"]);
  });

  it("counts the low stock not sold in 30 days apart from the low list, by the same on-hand rule", async () => {
    product("low-sold", 5);
    batch("b1", "low-sold", 2, null);
    sold("s1", "low-sold");
    product("low-unsold", 5);
    batch("b2", "low-unsold", 3, null);
    product("at-level-sold-long-ago", 5);
    batch("b3", "at-level-sold-long-ago", 5, null);
    sold("s2", "at-level-sold-long-ago", "2026-11-01T10:00:00.000Z");
    product("out-unsold", 5);
    batch("b4", "out-unsold", 0, null);
    product("untracked", 5);
    batch("b5", "untracked", 2, null);
    db.run("UPDATE products SET track_stock = 0 WHERE id = 'untracked'");
    product("inactive-batch", 5);
    batch("b6", "inactive-batch", 2, null, { active: 0 });
    product("expired-batch", 5);
    batch("b7", "expired-batch", 2, "2026-12-01");
    product("no-reorder-level", 0);
    batch("b8", "no-reorder-level", 1, null);
    product("healthy", 5);
    batch("b9", "healthy", 50, null);
    product("theirs", 5, OTHER);
    batch("b10", "theirs", 2, null, { store: OTHER });

    const data = await attention.getStockAttention(90);

    expect(ids(data.lowStock.products)).toEqual(["low-sold"]);
    expect(data.lowStock.unsoldCount).toBe(2);
  });

  it("leaves out an untracked item and a deleted sale", async () => {
    product("menu", 5);
    db.run("UPDATE products SET track_stock = 0 WHERE id = 'menu'");
    sold("s1", "menu");
    product("voided", 5);
    sold("s2", "voided");
    db.run("UPDATE sales SET _deleted = 1 WHERE id = 's2'");

    expect((await attention.getStockAttention(90)).outOfStock.products).toEqual([]);
  });

  it("ignores another store's batches and products", async () => {
    product("mine");
    batch("b-other", "mine", 5, "2026-12-01", { store: OTHER });
    product("theirs", 0, OTHER);
    batch("b-theirs", "theirs", 5, "2026-12-01", { store: OTHER });

    expect((await attention.getStockAttention(90)).expired.products).toEqual([]);
  });

  it("badges the sidebar with expired plus out of stock", async () => {
    product("expired");
    batch("b1", "expired", 5, "2026-12-01");
    product("out", 5);
    sold("s1", "out");
    product("low", 5);
    batch("b2", "low", 1, null);
    sold("s2", "low");
    product("expiring");
    batch("b3", "expiring", 5, "2027-01-10");

    expect(attention.attentionBadgeCount(await attention.getStockAttention(90))).toBe(2);
  });

  it("opens exactly the counted products from each catalog filter", async () => {
    product("expired", 5);
    batch("b1", "expired", 5, "2026-12-01");
    batch("b1-fresh", "expired", 9, "2027-06-01");
    product("expiring-later-batch");
    batch("b2", "expiring-later-batch", 5, "2028-01-01");
    batch("b2-soon", "expiring-later-batch", 5, "2027-01-15");
    product("expired-empty");
    batch("b3", "expired-empty", 0, "2026-12-01");
    product("out", 5);
    sold("s1", "out");
    product("low", 5);
    batch("b4", "low", 1, null);
    sold("s2", "low");

    const data = await attention.getStockAttention(90);

    expect(await catalogMatches("expired")).toEqual(ids(data.expired.products));
    expect(await catalogMatches("expiring_soon")).toEqual(ids(data.expiring.products));
    expect(await catalogMatches("sold_out_of_stock")).toEqual(ids(data.outOfStock.products));
    expect(await catalogMatches("sold_low_stock")).toEqual(ids(data.lowStock.products));
    expect([data.expired.products.length, data.expiring.products.length, data.outOfStock.products.length, data.lowStock.products.length]).toEqual([1, 1, 1, 1]);
  });

  it("lists on the inventory page exactly the expired and expiring batches it counts", async () => {
    const { getExpiringBatches } = await import("@/lib/db/queries/inventory-alerts");
    product("p");
    batch("b-expired", "p", 5, "2026-12-01");
    batch("b-today", "p", 5, "2026-12-29");
    batch("b-inactive", "p", 5, "2026-12-01", { active: 0 });
    batch("b-empty", "p", 0, "2027-01-10");
    batch("b-later", "p", 5, "2027-12-01");

    const row = await stats.getStockBatchStats(90);
    const listed = (await getExpiringBatches(90)).map((b) => b.id);

    expect(listed).toEqual(["b-expired", "b-today"]);
    expect(listed).toHaveLength(Number(row.expired_count) + Number(row.expiring_soon_count));
  });

  it("finds recent sales through the store and date index", () => {
    const plan = db
      .exec(`EXPLAIN QUERY PLAN ${attention.recentlySoldSql(true)}`)[0]
      .values.map((row) => String(row[3]));

    expect(plan).toEqual([
      "SEARCH s USING INDEX idx_sales_store_id_created_at (store_id=? AND created_at>?)",
      "SEARCH si USING INDEX idx_sale_items_sale_id (sale_id=?)",
      "USE TEMP B-TREE FOR DISTINCT",
    ]);
  });

  it("names the product whose batch expires first, the first by name on a tie", async () => {
    product("later");
    batch("b-later", "later", 3, "2027-01-10");
    product("zeta");
    batch("b-zeta", "zeta", 3, "2027-01-02");
    product("alpha");
    batch("b-alpha-1", "alpha", 3, "2027-01-20");
    batch("b-alpha-2", "alpha", 3, "2027-01-02");

    const data = await attention.getStockAttention(90);

    expect(data.expiring.nearestExpiry).toBe("2027-01-02");
    expect(data.expiring.nearestProduct).toBe("name alpha");
  });

  it("names no product when nothing is expiring", async () => {
    product("fresh");
    batch("b-fresh", "fresh", 3, "2028-01-01");
    const data = await attention.getStockAttention(90);
    expect(data.expiring).toEqual({ products: [], batchCount: 0, nearestExpiry: null, nearestProduct: null });
  });
});
