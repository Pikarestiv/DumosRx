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
  let update: typeof import("@/lib/db/base-helpers").update;
  let logAction: typeof import("@/lib/db/local-database").logAction;
  let applyImportPlan: typeof import("@/lib/db/queries/product-import").applyImportPlan;
  let loadProductIndex: typeof import("@/lib/db/queries/product-import").loadProductIndex;
  let listImportRuns: typeof import("@/lib/db/queries/product-import-runs").listImportRuns;
  let undoImportRun: typeof import("@/lib/db/queries/product-import-runs").undoImportRun;
  let retryImportRecounts: typeof import("@/lib/db/queries/product-import-recounts").retryImportRecounts;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ insert, update } = await import("@/lib/db/base-helpers"));
    ({ logAction } = await import("@/lib/db/local-database"));
    ({ applyImportPlan, loadProductIndex } = await import("@/lib/db/queries/product-import"));
    ({ listImportRuns, undoImportRun } = await import("@/lib/db/queries/product-import-runs"));
    ({ retryImportRecounts } = await import("@/lib/db/queries/product-import-recounts"));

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

  const drainSyncQueue = () => db.run("DELETE FROM _sync_queue");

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

    drainSyncQueue();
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

  it("refuses to undo while this till has unsynced changes, leaving the imported batch and product live", async () => {
    const plan = buildImportPlan(
      [{ sheetRow: 2, row: { name: "Pending Item", sellingPrice: 500, quantity: 10, expiryDate: "2028-01-01" } }],
      [],
    );
    const res = await applyImportPlan(plan, undefined, { fileName: "pending.csv" });

    await expect(undoImportRun(res.runId!, "user-1")).rejects.toThrow(/unsynced change/i);
    expect(db.exec(`SELECT _deleted FROM products WHERE name = 'pending item'`)[0].values[0][0]).toBe(0);
    expect(db.exec(`SELECT _deleted FROM stock_batches`)[0].values[0][0]).toBe(0);
    expect(db.exec(`SELECT COUNT(*) FROM audit_logs WHERE action = 'PRODUCT_IMPORT_UNDO'`)[0].values[0][0]).toBe(0);

    drainSyncQueue();
    const undoRes = await undoImportRun(res.runId!, "user-1");
    expect(undoRes.batchesRemoved).toBe(1);
  });

  it("refuses to undo while offline even with nothing left to sync", async () => {
    const plan = buildImportPlan(
      [{ sheetRow: 2, row: { name: "Offline Item", sellingPrice: 500, quantity: 4, expiryDate: "2028-01-01" } }],
      [],
    );
    const res = await applyImportPlan(plan, undefined, { fileName: "offline.csv" });
    drainSyncQueue();

    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      await expect(undoImportRun(res.runId!, "user-1")).rejects.toThrow(/offline/i);
    } finally {
      onLine.mockRestore();
    }
    expect(db.exec(`SELECT _deleted FROM stock_batches`)[0].values[0][0]).toBe(0);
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

    drainSyncQueue();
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

  it("preserves a newly imported product if its fields were modified after the import", async () => {
    const plan = buildImportPlan(
      [{ sheetRow: 2, row: { name: "Edited Item", sellingPrice: 500, quantity: 10 } }],
      [],
    );
    const res = await applyImportPlan(plan, undefined, { fileName: "edited.csv" });
    const prodId = String(db.exec(`SELECT id FROM products WHERE name = 'edited item'`)[0].values[0][0]);

    await update("products", prodId, { selling_price: 999 });

    drainSyncQueue();
    const undoRes = await undoImportRun(res.runId!, "user-1");
    expect(undoRes.batchesRemoved).toBe(1);
    expect(undoRes.productsRemoved).toBe(0);
    expect(undoRes.keptProducts).toEqual([
      { productId: prodId, reason: "kept: product modified after import" },
    ]);
    expect(db.exec(`SELECT selling_price, _deleted FROM products WHERE id = '${prodId}'`)[0].values[0]).toEqual([999, 0]);
  });

  it("persists failed recount targets, retries only unresolved products, and is idempotent on repeat retry", async () => {
    db.run(`INSERT INTO products (id, store_id, name, selling_price, _deleted) VALUES ('p-done', 'store-a', 'already done', 100, 0), ('p-fail', 'store-a', 'needs retry', 100, 0)`);
    db.run(`INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, is_active, _deleted) VALUES ('b-done', 'store-a', 'p-done', 'B1', 5, 1, 0), ('b-fail', 'store-a', 'p-fail', 'B2', 2, 1, 0)`);

    const runId = "run-recount-retry";
    await logAction("PRODUCT_IMPORT_RUN", "products", runId, { file_name: "recount.csv", created: 0, updated: 2, batches: 0, skipped: 0, recounted: 1 }, undefined, runId);
    await logAction("PRODUCT_IMPORT_RECOUNT", "products", "p-done", { productId: "p-done", productName: "already done", targetQty: 5, status: "done" }, undefined, runId);
    await logAction("PRODUCT_IMPORT_RECOUNT", "products", "p-fail", { productId: "p-fail", productName: "needs retry", targetQty: 12, status: "failed", reason: "Simulated lock" }, undefined, runId);

    const beforeRuns = await listImportRuns();
    expect(beforeRuns[0].hasFailedRecounts).toBe(true);

    const firstRetry = await retryImportRecounts(runId, "user-1");
    expect(firstRetry).toHaveLength(1);
    expect(firstRetry[0]).toMatchObject({ productId: "p-fail", status: "done" });
    expect(db.exec(`SELECT SUM(quantity) FROM stock_batches WHERE product_id = 'p-fail'`)[0].values[0][0]).toBe(12);
    expect(db.exec(`SELECT SUM(quantity) FROM stock_batches WHERE product_id = 'p-done'`)[0].values[0][0]).toBe(5);
    expect(db.exec(`SELECT COUNT(*) FROM products`)[0].values[0][0]).toBe(2);

    const afterRuns = await listImportRuns();
    expect(afterRuns[0].hasFailedRecounts).toBe(false);

    const secondRetry = await retryImportRecounts(runId, "user-1");
    expect(secondRetry).toEqual([]);
    expect(db.exec(`SELECT COUNT(*) FROM stock_audits`)[0].values[0][0]).toBe(1);
  });

  it("skips recount retry if stock moved after the import run, and treats done/skipped as terminal regardless of sync timestamp order", async () => {
    db.run(`INSERT INTO products (id, store_id, name, selling_price, _deleted) VALUES ('p-moved', 'store-a', 'moved after', 100, 0), ('p-skew', 'store-a', 'clock skew', 100, 0)`);
    db.run(`INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, is_active, _deleted) VALUES ('b-moved', 'store-a', 'p-moved', 'B1', 7, 1, 0), ('b-skew', 'store-a', 'p-skew', 'B2', 10, 1, 0)`);

    const runId = "run-stale-and-skew";
    db.run(
      `INSERT INTO audit_logs (id, store_id, action, table_name, record_id, correlation_id, details, created_at)
       VALUES ('a-run', 'store-a', 'PRODUCT_IMPORT_RUN', 'products', '${runId}', '${runId}', '{"file_name":"stale.csv"}', '2026-12-21T10:00:00.000Z'),
              ('a-fail-moved', 'store-a', 'PRODUCT_IMPORT_RECOUNT', 'products', 'p-moved', '${runId}', '{"productId":"p-moved","productName":"moved after","targetQty":20,"status":"failed"}', '2026-12-21T10:00:01.000Z'),
              ('a-done-skew', 'store-a', 'PRODUCT_IMPORT_RECOUNT', 'products', 'p-skew', '${runId}', '{"productId":"p-skew","productName":"clock skew","targetQty":10,"status":"done"}', '2026-12-21T09:59:00.000Z'),
              ('a-fail-skew', 'store-a', 'PRODUCT_IMPORT_RECOUNT', 'products', 'p-skew', '${runId}', '{"productId":"p-skew","productName":"clock skew","targetQty":10,"status":"failed"}', '2026-12-21T10:00:05.000Z')`,
    );
    db.run(
      `INSERT INTO stock_movements (id, store_id, product_id, stock_batch_id, movement_type, quantity, created_at, _deleted)
       VALUES ('m-later', 'store-a', 'p-moved', 'b-moved', 'sale', -3, '2026-12-21T10:05:00.000Z', 0)`,
    );

    const outcomes = await retryImportRecounts(runId, "user-1");
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({
      productId: "p-moved",
      status: "skipped",
      reason: "skipped: stock changed after import",
    });
    // Stock of p-moved stays 7 (not overwritten to stale target 20), and p-skew is never retried.
    expect(db.exec(`SELECT SUM(quantity) FROM stock_batches WHERE product_id = 'p-moved'`)[0].values[0][0]).toBe(7);
    expect(db.exec(`SELECT COUNT(*) FROM stock_audits`)[0].values[0][0]).toBe(0);

    const runs = await listImportRuns();
    expect(runs[0].hasFailedRecounts).toBe(false);
  });
});
