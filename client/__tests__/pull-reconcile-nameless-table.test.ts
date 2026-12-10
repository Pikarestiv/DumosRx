import { describe, it, expect, beforeAll, vi } from "vitest";
import initSqlJs from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("reconcileDuplicateNames on a table without a name column", () => {
  let core: typeof import("@/lib/db/core");
  let pullReconcile: typeof import("@/lib/db/sync-engine/pull-reconcile");

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    pullReconcile = await import("@/lib/db/sync-engine/pull-reconcile");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    const db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  it("lets a pulled page of product_addons through instead of failing the whole pull", async () => {
    await expect(
      pullReconcile.reconcileDuplicateNames("product_addons", [
        { id: "pa-1", store_id: "s-1", parent_product_id: "p-1", addon_product_id: "p-2" },
      ]),
    ).resolves.toBeUndefined();
  });
});
