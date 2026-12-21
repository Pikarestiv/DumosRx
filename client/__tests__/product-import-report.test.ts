import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { buildImportPlan } from "@/lib/product-import/import-plan";
import {
  buildImportReportFilename,
  isSyncStale,
  planToReportRows,
  resultToReportRows,
} from "@/lib/product-import/import-report";
import { buildBlobFromRows } from "@/lib/utils/spreadsheet-io";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("Phase 4: run ID traceability, SHA-256 fingerprint, and CSV reports", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let applyImportPlan: typeof import("@/lib/db/queries/product-import").applyImportPlan;
  let computeFileSha256: typeof import("@/lib/db/queries/product-import").computeFileSha256;
  let findPreviousImportBySha256: typeof import("@/lib/db/queries/product-import").findPreviousImportBySha256;
  let loadProductIndex: typeof import("@/lib/db/queries/product-import").loadProductIndex;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ applyImportPlan, computeFileSha256, findPreviousImportBySha256, loadProductIndex } = await import(
      "@/lib/db/queries/product-import"
    ));

    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    core.setActiveStoreId("store-a");
    db.run(`
      DELETE FROM products; DELETE FROM categories; DELETE FROM suppliers;
      DELETE FROM stock_batches; DELETE FROM stock_movements;
      DELETE FROM stock_audits; DELETE FROM audit_logs; DELETE FROM _sync_queue;
    `);
  });

  it("stamps correlation_id = runId on every product, batch, and movement audit row and writes one PRODUCT_IMPORT_RUN summary", async () => {
    const bytes = new TextEncoder().encode("Product Name,Quantity\nAmoxil,10\n").buffer;
    const sha256 = await computeFileSha256(bytes);

    const plan = buildImportPlan(
      [
        { sheetRow: 2, row: { name: "Amoxil", sellingPrice: 500, quantity: 10, expiryDate: "2028-01-01" } },
        { sheetRow: 3, row: { name: "Amoxil", sellingPrice: 500, quantity: 5, expiryDate: "2029-01-01" } },
      ],
      await loadProductIndex(),
    );

    const result = await applyImportPlan(plan, undefined, {
      fileName: "stock.csv",
      fileSha256: sha256,
      sheetName: "Sheet1",
      rowCount: 2,
      deviceLabel: "Front Till",
    });

    expect(result.runId).toBeTruthy();
    const runId = result.runId!;

    const movementRefs = db.exec(`SELECT DISTINCT reference_id FROM stock_movements`)[0].values;
    expect(movementRefs).toEqual([[runId]]);

    const auditRows = db.exec(
      `SELECT action, table_name, correlation_id, details FROM audit_logs WHERE correlation_id = '${runId}'`,
    )[0].values;

    const summaryRows = auditRows.filter(([action]) => action === "PRODUCT_IMPORT_RUN");
    expect(summaryRows).toHaveLength(1);
    const details = JSON.parse(String(summaryRows[0][3]));
    expect(details).toMatchObject({
      file_name: "stock.csv",
      file_sha256: sha256,
      sheet_name: "Sheet1",
      row_count: 2,
      created: 1,
      updated: 0,
      unchanged: 0,
      batches: 2,
      skipped: 0,
      recounted: 0,
      device_label: "Front Till",
    });

    const insertTables = auditRows.filter(([action]) => action === "INSERT").map(([, table]) => table);
    expect(insertTables).toContain("products");
    expect(insertTables).toContain("stock_batches");
    expect(insertTables).toContain("stock_movements");

    const prev = await findPreviousImportBySha256(sha256);
    expect(prev).toMatchObject({
      runId,
      deviceLabel: "Front Till",
      fileName: "stock.csv",
    });
  });

  it("generates preview and result report rows with DD/MM/YYYY dates and escapes formula-like product names in CSV", async () => {
    const plan = buildImportPlan(
      [
        {
          sheetRow: 2,
          row: { name: '=HYPERLINK("http://evil","Click")', sellingPrice: 100, quantity: 4, expiryDate: "2028-05-09" },
        },
        { sheetRow: 3, row: { name: "No Qty Item", sellingPrice: 200 } },
        { sheetRow: 4, row: { name: "" } },
      ],
      [],
    );
    plan.cellIssues.push({ sheetRow: 5, field: "expiry_date", rawValue: "13/2026", message: "Expiry '13/2026' unreadable, left blank" });

    const preview = planToReportRows(plan);
    expect(preview.rows).toHaveLength(4);
    expect(preview.rows[0]["Expiry (DD/MM/YYYY)"]).toBe("09/05/2028");
    expect(preview.rows[0]["Batch number"]).toBe("Opening Stock");
    expect(preview.rows[1]["Batch number"]).toBe("");
    expect(preview.rows[2].Action).toBe("skipped");
    expect(preview.rows[3].Action).toBe("invalid_cell");

    const blob = await buildBlobFromRows(preview.headers, preview.rows, "csv");
    const csvText = await blob.text();
    expect(csvText).toContain("'=HYPERLINK");

    const resultRows = resultToReportRows(plan, { created: 2, updated: 0, skipped: [], stockAdjusted: 0 });
    expect(resultRows.headers).toContain("Result");
    expect(resultRows.rows[0].Result).toBe("Created");

    expect(buildImportReportFilename("preview", new Date(2026, 11, 21, 9, 5))).toBe("import-preview-21-12-2026_0905.csv");
    expect(isSyncStale(null)).toBe(true);
    expect(isSyncStale(new Date(Date.now() - 20 * 60_000).toISOString())).toBe(true);
    expect(isSyncStale(new Date(Date.now() - 5 * 60_000).toISOString())).toBe(false);
  });
});
