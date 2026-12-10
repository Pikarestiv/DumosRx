import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("stock overview data", () => {
  let db: Database;
  let queries: typeof import("@/lib/db/queries/inventory-batches");

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    queries = await import("@/lib/db/queries/inventory-batches");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId(null);
  });

  beforeEach(() => {
    db.run("DELETE FROM products; DELETE FROM stock_batches;");
    db.run(`INSERT INTO products (id, name, selling_price, reorder_level, track_stock, _synced) VALUES
      ('legacy', 'legacy item', 100, 5, NULL, 1),
      ('counted', 'counted item', 100, 5, 1, 1),
      ('fresh', 'made fresh dish', 100, 5, 0, 1)`);
  });

  it("lists tracked and legacy NULL products but never an item that keeps no quantity", async () => {
    const rows = await queries.getStockOverviewData();

    expect(rows.map((row) => row.id).sort()).toEqual(["counted", "legacy"]);
  });
});
