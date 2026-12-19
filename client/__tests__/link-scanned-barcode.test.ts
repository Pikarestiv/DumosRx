import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("linkBarcodeToProduct", () => {
  let db: Database;
  let link: typeof import("@/lib/pos/link-scanned-barcode");

  const row = (sql: string) => db.exec(sql)[0]?.values ?? [];

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    link = await import("@/lib/pos/link-scanned-barcode");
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
    db.run("DELETE FROM products; DELETE FROM _sync_queue;");
    db.run(`INSERT INTO products (id, name, selling_price, barcode, _synced) VALUES ('para', 'paracetamol', 100, NULL, 1)`);
    db.run(`INSERT INTO products (id, name, selling_price, barcode, _synced) VALUES ('vitc', 'vitamin c', 1500, 'ABC123', 1)`);
  });

  it("saves the trimmed code on the product and queues it for sync like any product edit", async () => {
    await link.linkBarcodeToProduct("para", "  6154000123457 ");
    expect(row("SELECT barcode, _synced FROM products WHERE id = 'para'")).toEqual([["6154000123457", 0]]);
    const queued = row("SELECT table_name, record_id, operation, payload FROM _sync_queue WHERE table_name = 'products'");
    expect(queued).toHaveLength(1);
    expect(queued[0].slice(0, 3)).toEqual(["products", "para", "UPDATE"]);
    expect(JSON.parse(String(queued[0][3])).barcode).toBe("6154000123457");
  });

  it("replaces a product's existing barcode", async () => {
    await link.linkBarcodeToProduct("vitc", "999");
    expect(row("SELECT barcode FROM products WHERE id = 'vitc'")).toEqual([["999"]]);
  });

  it("refuses a code another product already has, ignoring case and spaces", async () => {
    await expect(link.linkBarcodeToProduct("para", " abc123 ")).rejects.toBeInstanceOf(link.BarcodeInUseError);
    await expect(link.linkBarcodeToProduct("para", "abc123")).rejects.toThrow(/vitamin c/);
    expect(row("SELECT barcode FROM products WHERE id = 'para'")).toEqual([[null]]);
    expect(row("SELECT COUNT(*) FROM _sync_queue")).toEqual([[0]]);
  });

  it("ignores deleted products when checking for a clash", async () => {
    db.run("UPDATE products SET _deleted = 1 WHERE id = 'vitc'");
    await link.linkBarcodeToProduct("para", "ABC123");
    expect(row("SELECT barcode FROM products WHERE id = 'para'")).toEqual([["ABC123"]]);
  });

  it("rejects an empty code without writing", async () => {
    await expect(link.linkBarcodeToProduct("para", "   ")).rejects.toThrow();
    expect(row("SELECT COUNT(*) FROM _sync_queue")).toEqual([[0]]);
  });
});
