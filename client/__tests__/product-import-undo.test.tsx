import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { render, screen, cleanup } from "@testing-library/react";
import { buildImportPlan } from "@/lib/product-import/import-plan";
import { ImportHistoryDialog } from "@/components/stock-batch/import/import-history-dialog";

let mockPermissions = new Set(["manage_products", "delete_products"]);

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ user: { id: "user-1", role: "staff" } }),
}));

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: (perm: string) => mockPermissions.has(perm),
}));

vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
}));

vi.mock("@/lib/hooks/use-hydrated", () => ({
  useHydrated: () => true,
}));

describe("Phase 6: Import history and undo", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let insert: typeof import("@/lib/db/base-helpers").insert;
  let applyImportPlan: typeof import("@/lib/db/queries/product-import").applyImportPlan;
  let loadProductIndex: typeof import("@/lib/db/queries/product-import").loadProductIndex;
  let listImportRuns: typeof import("@/lib/db/queries/product-import-runs").listImportRuns;
  let undoImportRun: typeof import("@/lib/db/queries/product-import-runs").undoImportRun;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ insert } = await import("@/lib/db/base-helpers"));
    ({ applyImportPlan, loadProductIndex } = await import("@/lib/db/queries/product-import"));
    ({ listImportRuns, undoImportRun } = await import("@/lib/db/queries/product-import-runs"));

    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    cleanup();
    mockPermissions = new Set(["manage_products", "delete_products"]);
    core.setActiveStoreId("store-a");
    db.run(`
      DELETE FROM prescription_items; DELETE FROM purchase_order_items; DELETE FROM sale_items;
      DELETE FROM products; DELETE FROM categories; DELETE FROM suppliers;
      DELETE FROM stock_batches; DELETE FROM stock_movements;
      DELETE FROM stock_audits; DELETE FROM audit_logs; DELETE FROM _sync_queue;
    `);
  });

  it("undoes an untouched run, removes new products and batches, restores stock, and refuses a second undo", async () => {
    db.run(`INSERT INTO products (id, store_id, name, selling_price, _deleted) VALUES ('p-ex', 'store-a', 'existing item', 100, 0)`);

    const plan = buildImportPlan(
      [
        { sheetRow: 2, row: { name: "Existing Item", sellingPrice: 150 } },
        { sheetRow: 3, row: { name: "New Item", sellingPrice: 500, quantity: 10, expiryDate: "2028-01-01" } },
      ],
      await loadProductIndex(),
    );
    const res = await applyImportPlan(plan, undefined, { fileName: "run1.csv" });
    const runId = res.runId!;

    const undoRes = await undoImportRun(runId, "user-1");
    expect(undoRes.batchesRemoved).toBe(1);
    expect(undoRes.productsRemoved).toBe(1);

    // Existing updated product is untouched by undo.
    const existing = db.exec(`SELECT selling_price, _deleted FROM products WHERE id = 'p-ex'`)[0].values[0];
    expect(existing).toEqual([150, 0]);

    // New product and batch are soft-deleted, and derived stock movement sums to 0.
    expect(db.exec(`SELECT _deleted FROM products WHERE name = 'new item'`)[0].values[0][0]).toBe(1);
    expect(db.exec(`SELECT SUM(quantity) FROM stock_movements`)[0].values[0][0]).toBe(0);

    // Second undo is refused.
    await expect(undoImportRun(runId, "user-1")).rejects.toThrow(/already been undone/i);
  });

  it("keeps a batch that had a sale or later manual adjustment at its remaining stock, and keeps its product", async () => {
    const plan = buildImportPlan(
      [
        { sheetRow: 2, row: { name: "Sold Item", sellingPrice: 400, quantity: 10, expiryDate: "2028-01-01" } },
        { sheetRow: 3, row: { name: "Adjusted Item", sellingPrice: 300, quantity: 8, expiryDate: "2028-02-01" } },
      ],
      [],
    );
    const res = await applyImportPlan(plan, undefined, { fileName: "run2.csv" });
    const runId = res.runId!;

    const soldBatchId = String(
      db.exec(`SELECT sb.id FROM stock_batches sb JOIN products p ON p.id = sb.product_id WHERE p.name = 'sold item'`)[0].values[0][0],
    );
    const soldProdId = String(db.exec(`SELECT id FROM products WHERE name = 'sold item'`)[0].values[0][0]);
    await insert("stock_movements", {
      product_id: soldProdId,
      stock_batch_id: soldBatchId,
      movement_type: "sale",
      quantity: -3,
    });

    const adjBatchId = String(
      db.exec(`SELECT sb.id FROM stock_batches sb JOIN products p ON p.id = sb.product_id WHERE p.name = 'adjusted item'`)[0].values[0][0],
    );
    const adjProdId = String(db.exec(`SELECT id FROM products WHERE name = 'adjusted item'`)[0].values[0][0]);
    await insert("stock_movements", {
      product_id: adjProdId,
      stock_batch_id: adjBatchId,
      movement_type: "adjustment",
      quantity: 2,
    });

    const undoRes = await undoImportRun(runId, "user-1");
    expect(undoRes.batchesRemoved).toBe(0);
    expect(undoRes.productsRemoved).toBe(0);
    expect(undoRes.keptBatches).toHaveLength(2);
    expect(undoRes.keptBatches[0].reason).toBe("kept: stock already sold or moved");

    expect(db.exec(`SELECT quantity FROM stock_batches WHERE id = '${soldBatchId}'`)[0].values[0][0]).toBe(7);
    expect(db.exec(`SELECT quantity FROM stock_batches WHERE id = '${adjBatchId}'`)[0].values[0][0]).toBe(10);
  });

  it("hides the Undo button when the user lacks delete_products permission", async () => {
    const plan = buildImportPlan(
      [{ sheetRow: 2, row: { name: "Perm Item", sellingPrice: 200, quantity: 5 } }],
      [],
    );
    await applyImportPlan(plan, undefined, { fileName: "perm.csv" });
    const runs = await listImportRuns();
    expect(runs).toHaveLength(1);

    mockPermissions = new Set(["manage_products"]);
    render(<ImportHistoryDialog open onOpenChange={vi.fn()} />);

    expect(await screen.findByText("perm.csv")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Undo imported stock and new products/i })).toBeNull();
  });
});
