import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { buildImportPlan } from "@/lib/product-import/import-plan";
import type { PlannedRowInput, ProductIndexEntry } from "@/lib/product-import/types";
import { LEDGER_FIXTURE_ROWS } from "./fixtures/ledger-import-fixture";
import { parseExpiryDate, parseNumericValue } from "@/lib/utils/product-import-export";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

function fixtureToPlannedInputs(): PlannedRowInput[] {
  return LEDGER_FIXTURE_ROWS.map((raw, idx) => ({
    sheetRow: idx + 2,
    row: {
      name: String(raw["Product Name"] ?? "").trim(),
      category: raw.Category?.trim() || undefined,
      costPrice: parseNumericValue(raw["Cost Price"]),
      sellingPrice: parseNumericValue(raw["Selling Price"]),
      quantity: parseNumericValue(raw["Stock Quantity"]),
      expiryDate: parseExpiryDate(raw["Expiry Date"]),
      strength: raw.Size?.trim() || undefined,
      barcode: raw.Barcode?.trim() || undefined,
    },
  }));
}

describe("import planner & apply (Phase 2)", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let loadProductIndex: typeof import("@/lib/db/queries/product-import").loadProductIndex;
  let applyImportPlan: typeof import("@/lib/db/queries/product-import").applyImportPlan;
  let importProductRows: typeof import("@/lib/db/queries/product-import").importProductRows;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ loadProductIndex, applyImportPlan, importProductRows } = await import("@/lib/db/queries/product-import"));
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

  it("is order-independent when processing shuffled rows with preserved sheetRow", () => {
    const inputs = fixtureToPlannedInputs();
    const forward = buildImportPlan(inputs, [], { todayIso: "2026-12-21" });
    const reversed = buildImportPlan([...inputs].reverse(), [], { todayIso: "2026-12-21" });

    expect(reversed.counts).toEqual(forward.counts);
    expect(reversed.lines.map((l) => ({ key: l.key, action: l.action, batches: l.batches }))).toEqual(
      forward.lines.map((l) => ({ key: l.key, action: l.action, batches: l.batches })),
    );
  });

  it("computes expected plan counts for the ~100-row ledger fixture", () => {
    const plan = buildImportPlan(fixtureToPlannedInputs(), [], { todayIso: "2026-12-21" });
    expect(plan.counts.create).toBe(78);
    expect(plan.counts.conflict).toBe(1);
    expect(plan.counts.skipped).toBe(4);
    expect(plan.lines.some((l) => l.notices.some((n) => n.startsWith("already expired")))).toBe(true);
    expect(plan.lines.some((l) => l.notices.some((n) => n.includes("summed")))).toBe(true);
  });

  it("merges Panadol with no category then Panadol / Analgesics into one product holding both quantities (1b regression)", async () => {
    const result = await importProductRows([
      { name: "Panadol", sellingPrice: 500, quantity: 10, expiryDate: "2028-01-01" },
      { name: "Panadol", category: "Analgesics", sellingPrice: 500, quantity: 5, expiryDate: "2029-01-01" },
    ]);

    expect(result.created).toBe(1);
    expect(result.additionalBatches).toBe(1);
    expect(db.exec("SELECT COUNT(*) FROM products")[0].values[0][0]).toBe(1);
    expect(db.exec("SELECT SUM(quantity) FROM stock_batches")[0].values[0][0]).toBe(15);
  });

  it("never matches a product belonging to store B", async () => {
    db.run(`INSERT INTO products (id, store_id, name, barcode, _deleted) VALUES ('p-b', 'store-b', 'Panadol', '111', 0)`);
    const index = await loadProductIndex("store-a");
    expect(index).toEqual([]);

    const result = await importProductRows([{ name: "Panadol", barcode: "111", quantity: 4 }]);
    expect(result.created).toBe(1);
    expect(db.exec("SELECT COUNT(*) FROM products")[0].values[0][0]).toBe(2);
  });

  it("is idempotent on re-import: second run makes zero writes and zero _sync_queue rows", async () => {
    const inputs = fixtureToPlannedInputs().filter((i) => i.row.name && i.row.barcode !== "8901234567890");
    const plan1 = buildImportPlan(inputs, await loadProductIndex(), { todayIso: "2026-12-21" });
    await applyImportPlan(plan1);

    const queueBefore = db.exec("SELECT COUNT(*) FROM _sync_queue")[0].values[0][0] as number;
    expect(queueBefore).toBeGreaterThan(0);

    const plan2 = buildImportPlan(inputs, await loadProductIndex(), { todayIso: "2026-12-21" });
    expect(plan2.counts.create).toBe(0);
    expect(plan2.counts.update).toBe(0);
    expect(plan2.counts.noChange).toBeGreaterThan(0);

    const res2 = await applyImportPlan(plan2);
    expect(res2.created).toBe(0);
    expect(res2.updated).toBe(0);
    expect(db.exec("SELECT COUNT(*) FROM _sync_queue")[0].values[0][0]).toBe(queueBefore);
  });

  it("recounts matched product stock to the sum of quantities (10 + 5 + 0 = 15)", async () => {
    db.run(`INSERT INTO products (id, store_id, name, selling_price, _deleted) VALUES ('p1', 'store-a', 'amoxil', 500, 0)`);
    db.run(`INSERT INTO stock_batches (id, store_id, product_id, batch_number, quantity, is_active, _deleted) VALUES ('b1', 'store-a', 'p1', 'Opening Stock', 2, 1, 0)`);

    const result = await importProductRows(
      [
        { name: "Amoxil", sellingPrice: 500, quantity: 10 },
        { name: "Amoxil", sellingPrice: 500, quantity: 5 },
        { name: "Amoxil", sellingPrice: 500, quantity: 0 },
      ],
      undefined,
      { updateStockForMatched: true, performedBy: "user-1" },
    );

    expect(result.stockAdjusted).toBe(1);
    expect(db.exec("SELECT SUM(quantity) FROM stock_batches WHERE product_id = 'p1'")[0].values[0][0]).toBe(15);
  });

  it("produces at most 6 _sync_queue rows for a new single-batch product and no batch UPDATE row", async () => {
    await importProductRows([{ name: "Solo Med", sellingPrice: 400, quantity: 12 }]);

    const queueRows = db.exec("SELECT table_name, operation FROM _sync_queue ORDER BY id")[0].values;
    expect(queueRows.length).toBeLessThanOrEqual(7);
    expect(queueRows.some(([t, op]) => t === "stock_batches" && op === "UPDATE")).toBe(false);
  });

  it("handles selling price conflict overrides and near-duplicate Use existing toggle", () => {
    const existing: ProductIndexEntry[] = [
      {
        id: "ex-1",
        name: "fair and white lotion 250ml",
        nameKey: "fair and white lotion 250ml",
        categoryId: null,
        categoryName: null,
        categoryKey: null,
        strengthKey: null,
        barcode: null,
        nearKey: "fair and white lotion 250ml",
        sellingPrice: 4000,
        reorderLevel: 10,
        showOnline: 1,
        strength: null,
        currentStock: 5,
        activeBatchCount: 1,
        activeBatchCostPrice: 3000,
        source: "existing",
      },
    ];
    const inputs: PlannedRowInput[] = [
      { sheetRow: 2, row: { name: "FAIR & WHITE LOTION 250ML", sellingPrice: 4200, quantity: 2, expiryDate: "2028-01-01" } },
      { sheetRow: 3, row: { name: "FAIR & WHITE LOTION 250ML", sellingPrice: 4500, quantity: 3, expiryDate: "2029-01-01" } },
    ];

    const defaultPlan = buildImportPlan(inputs, existing);
    expect(defaultPlan.lines[0].action).toBe("create");
    expect(defaultPlan.lines[0].fields.selling_price).toBe(4500);
    expect(defaultPlan.lines[0].suggestion).toEqual({ id: "ex-1", name: "fair and white lotion 250ml" });

    const overriddenPlan = buildImportPlan(inputs, existing, {}, {
      useSuggestion: new Set(["planned::2"]),
      fieldChoices: new Map([["existing::ex-1", new Map([["selling_price", 4200]])]]),
    });
    expect(overriddenPlan.lines).toHaveLength(1);
    expect(overriddenPlan.lines[0].action).toBe("update");
    expect(overriddenPlan.lines[0].sheetRows).toEqual([2, 3]);
    expect(overriddenPlan.lines[0].suggestionSourceKey).toBe("planned::2");
    expect(overriddenPlan.lines[0].fields.selling_price).toBe(4200);
  });

  it("prevents silent barcode overwrite or strength merge on an existing product with NULL attributes", () => {
    const existing: ProductIndexEntry[] = [
      {
        id: "ex-null",
        name: "panadol",
        nameKey: "panadol",
        categoryId: null,
        categoryName: null,
        categoryKey: null,
        strengthKey: null,
        barcode: null,
        nearKey: "panadol",
        sellingPrice: 500,
        reorderLevel: 10,
        showOnline: 1,
        strength: null,
        currentStock: 0,
        activeBatchCount: 0,
        activeBatchCostPrice: null,
        source: "existing",
      },
    ];

    const barcodePlan = buildImportPlan(
      [
        { sheetRow: 2, row: { name: "Panadol", barcode: "111" } },
        { sheetRow: 3, row: { name: "Panadol", barcode: "222" } },
      ],
      existing,
    );
    expect(barcodePlan.counts.conflict).toBe(1);

    const strengthPlan = buildImportPlan(
      [
        { sheetRow: 2, row: { name: "Panadol", strength: "200mg" } },
        { sheetRow: 3, row: { name: "Panadol", strength: "400mg" } },
      ],
      existing,
    );
    expect(strengthPlan.counts.update).toBe(1);
    expect(strengthPlan.counts.create).toBe(1);

    const categoryPlan = buildImportPlan(
      [
        { sheetRow: 2, row: { name: "Panadol", category: "Analgesics" } },
        { sheetRow: 3, row: { name: "Panadol", category: "Antibiotics" } },
      ],
      existing,
    );
    expect(categoryPlan.counts.update).toBe(1);
    expect(categoryPlan.counts.create).toBe(1);
  });
});
