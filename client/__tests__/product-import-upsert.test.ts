import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("importProductRows", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let importProductRows: typeof import("@/lib/db/queries/product-import").importProductRows;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    ({ importProductRows } = await import("@/lib/db/queries/product-import"));

    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({
      locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm"),
    });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    core.__setDatabaseForTesting(db);
  });

  beforeEach(() => {
    db.run(`
      DELETE FROM products; DELETE FROM categories; DELETE FROM suppliers;
      DELETE FROM stock_batches; DELETE FROM _sync_queue;
    `);
  });

  it("creates a new product plus one opening-stock batch, and resolves/creates its category and supplier", async () => {
    const result = await importProductRows([
      {
        name: "CYPRI GOLD SMALL SYRUP",
        category: "DRUGS",
        supplier: "System",
        costPrice: 249.91,
        sellingPrice: 1000,
        quantity: 3,
        barcode: "114",
      },
    ]);

    expect(result).toEqual({ created: 1, updated: 0, skipped: [], stockAdjusted: 0 });

    const products = db.exec(
      `SELECT p.name, p.selling_price, p.barcode, c.name as category_name
       FROM products p LEFT JOIN categories c ON c.id = p.category_id`,
    );
    // Names/categories are normalized to lowercase on write (see
    // withNormalizedName in base-helpers.ts) regardless of the input casing.
    expect(products[0].values[0]).toEqual([
      "cypri gold small syrup",
      1000,
      "114",
      "drugs",
    ]);

    const batches = db.exec(
      `SELECT sb.quantity, sb.cost_price, sb.batch_number, sb.expiry_date, s.name as supplier_name
       FROM stock_batches sb LEFT JOIN suppliers s ON s.id = sb.supplier_id`,
    );
    expect(batches[0].values[0]).toEqual([3, 249.91, "Opening Stock", null, "System"]);
  });

  it("updates an existing product matched by barcode without creating a second batch", async () => {
    db.run(
      `INSERT INTO products (id, name, barcode, selling_price, _deleted) VALUES ('p1', 'OLD NAME', '114', 500, 0)`,
    );
    db.run(
      `INSERT INTO stock_batches (id, product_id, quantity, _deleted, is_active) VALUES ('b1', 'p1', 10, 0, 1)`,
    );

    const result = await importProductRows([
      { name: "CYPRI GOLD SMALL SYRUP", sellingPrice: 1000, quantity: 3, barcode: "114" },
    ]);

    expect(result).toEqual({ created: 0, updated: 1, skipped: [], stockAdjusted: 0 });

    const products = db.exec(`SELECT name, selling_price FROM products WHERE id = 'p1'`);
    expect(products[0].values[0]).toEqual(["OLD NAME", 1000]);

    const batchCount = db.exec(`SELECT COUNT(*) FROM stock_batches WHERE product_id = 'p1'`);
    expect(batchCount[0].values[0][0]).toBe(1); // still just the original batch
  });

  it("updates the matched product's cost_price when it has exactly one active batch (High/Medium bug fix)", async () => {
    db.run(
      `INSERT INTO products (id, name, barcode, selling_price, _deleted) VALUES ('p1', 'OLD NAME', '114', 500, 0)`,
    );
    db.run(
      `INSERT INTO stock_batches (id, product_id, quantity, cost_price, _deleted, is_active) VALUES ('b1', 'p1', 10, 100, 0, 1)`,
    );

    const result = await importProductRows([
      { name: "CYPRI GOLD SMALL SYRUP", costPrice: 150, barcode: "114" },
    ]);

    expect(result).toEqual({ created: 0, updated: 1, skipped: [], stockAdjusted: 0 });
    const rows = db.exec(`SELECT cost_price FROM stock_batches WHERE id = 'b1'`);
    expect(rows[0].values[0][0]).toBe(150);
  });

  it("leaves cost_price alone for a matched product with more than one active batch (ambiguous which to correct)", async () => {
    db.run(
      `INSERT INTO products (id, name, barcode, selling_price, _deleted) VALUES ('p1', 'OLD NAME', '114', 500, 0)`,
    );
    db.run(
      `INSERT INTO stock_batches (id, product_id, quantity, cost_price, _deleted, is_active) VALUES
        ('b1', 'p1', 10, 100, 0, 1),
        ('b2', 'p1', 5, 120, 0, 1)`,
    );

    await importProductRows([{ name: "CYPRI GOLD SMALL SYRUP", costPrice: 150, barcode: "114" }]);

    const rows = db.exec(`SELECT id, cost_price FROM stock_batches WHERE product_id = 'p1' ORDER BY id`);
    expect(rows[0].values).toEqual([
      ["b1", 100],
      ["b2", 120],
    ]);
  });

  it("treats the same name in different categories as distinct products", async () => {
    db.run(`INSERT INTO categories (id, name, _deleted) VALUES ('c1', 'DRUGS', 0)`);
    db.run(
      `INSERT INTO products (id, name, category_id, _deleted) VALUES ('p1', 'PARACETAMOL', 'c1', 0)`,
    );

    const result = await importProductRows([
      { name: "PARACETAMOL", category: "OTC", quantity: 5 },
    ]);

    expect(result.created).toBe(1);
    // COLLATE NOCASE rather than asserting a specific case:
    // Rationale: docs/CLIENT_COMMENTS.md#line-__tests__-product-import-upsert-test-ts-L137
    const count = db.exec(`SELECT COUNT(*) FROM products WHERE name = 'PARACETAMOL' COLLATE NOCASE`);
    expect(count[0].values[0][0]).toBe(2);
  });

  it("updates an existing categoryless, barcode-less product when the re-import adds a category, instead of creating a duplicate", async () => {
    db.run(
      `INSERT INTO products (id, name, category_id, _deleted) VALUES ('p1', 'CYPRI GOLD SMALL SYRUP', NULL, 0)`,
    );

    const result = await importProductRows([
      { name: "CYPRI GOLD SMALL SYRUP", category: "DRUGS" },
    ]);

    expect(result).toEqual({ created: 0, updated: 1, skipped: [], stockAdjusted: 0 });

    const products = db.exec(
      `SELECT p.id, c.name as category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id`,
    );
    expect(products[0].values).toEqual([["p1", "drugs"]]);
  });

  it("reports a skipped row without throwing when the name is blank", async () => {
    const result = await importProductRows([{ name: "" }]);
    expect(result).toEqual({
      created: 0,
      updated: 0,
      skipped: [{ row: 0, reason: "Missing product name" }],
      stockAdjusted: 0,
    });
  });

  it("updateStockForMatched: leaves matched products' stock alone by default, adjusts it when opted in", async () => {
    db.run(
      `INSERT INTO products (id, name, barcode, selling_price, _deleted) VALUES ('p1', 'OLD NAME', '114', 500, 0)`,
    );
    // Starts at 0 stock, matching the "created earlier with no opening
    // stock" case this option exists to fix.

    const defaultRun = await importProductRows([
      { name: "CYPRI GOLD SMALL SYRUP", quantity: 25, barcode: "114" },
    ]);
    expect(defaultRun).toEqual({ created: 0, updated: 0, skipped: [], stockAdjusted: 0 });
    let batchCount = db.exec(`SELECT COUNT(*) FROM stock_batches WHERE product_id = 'p1'`);
    expect(batchCount[0].values[0][0]).toBe(0);

    const optedInRun = await importProductRows(
      [{ name: "CYPRI GOLD SMALL SYRUP", quantity: 25, barcode: "114" }],
      undefined,
      { updateStockForMatched: true, performedBy: "u1" },
    );
    expect(optedInRun).toEqual({ created: 0, updated: 1, skipped: [], stockAdjusted: 1 });

    const totalQty = db.exec(
      `SELECT SUM(quantity) FROM stock_batches WHERE product_id = 'p1' AND _deleted = 0 AND is_active = 1`,
    );
    expect(totalQty[0].values[0][0]).toBe(25);

    const audits = db.exec(
      `SELECT expected_quantity, actual_quantity, user_id, notes FROM stock_audits WHERE product_id = 'p1'`,
    );
    expect(audits[0].values[0]).toEqual([0, 25, "u1", "Bulk import stock update"]);

    // Re-running the same import again with an unchanged count shouldn't
    // report a phantom adjustment.
    batchCount = db.exec(`SELECT COUNT(*) FROM stock_batches WHERE product_id = 'p1' AND is_active = 1 AND _deleted = 0`);
    expect(batchCount[0].values[0][0]).toBe(1);
    const noopRun = await importProductRows(
      [{ name: "CYPRI GOLD SMALL SYRUP", quantity: 25, barcode: "114" }],
      undefined,
      { updateStockForMatched: true, performedBy: "u1" },
    );
    expect(noopRun.stockAdjusted).toBe(0);
  });

  // A-21: the matched-stock branch reconciles through submitStockAudit(), whose stock_audits.user_id is a constrained FK ser…
  // Rationale: docs/CLIENT_COMMENTS.md#line-__tests__-product-import-upsert-test-ts-L215
  it("refuses an updateStockForMatched import with no performing user, before writing anything", async () => {
    await expect(
      importProductRows(
        [{ name: "CYPRI GOLD SMALL SYRUP", quantity: 25, barcode: "114" }],
        undefined,
        { updateStockForMatched: true, performedBy: null },
      ),
    ).rejects.toThrow(/performing user/i);

    const products = db.exec(`SELECT COUNT(*) FROM products`);
    expect(products[0].values[0][0]).toBe(0);
  });

  it("reports progress after every row and finishes at completed === total", async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({
      name: `PRODUCT ${i}`,
      quantity: 1,
    }));
    const calls: Array<[number, number]> = [];

    await importProductRows(rows, (completed, total) => {
      calls.push([completed, total]);
    });

    expect(calls).toEqual([
      [1, 5],
      [2, 5],
      [3, 5],
      [4, 5],
      [5, 5],
    ]);
  });

  it("persists product and batch locations, keeps distinct shelves as separate batches, and updates existing location idempotently", async () => {
    const createRun = await importProductRows([
      { name: "Amoxil", quantity: 4, location: "Shelf A1", sellingPrice: 500 },
      { name: "Amoxil", quantity: 6, location: "Shelf B2", sellingPrice: 500 },
    ]);
    expect(createRun).toEqual({ created: 1, updated: 0, skipped: [], stockAdjusted: 0, additionalBatches: 1 });

    const productLoc = db.exec(`SELECT location FROM products WHERE name = 'amoxil' AND _deleted = 0`);
    expect(productLoc[0].values[0][0]).toBe("Shelf B2");

    const batchLocs = db.exec(
      `SELECT batch_number, quantity, location FROM stock_batches WHERE _deleted = 0 ORDER BY batch_number`,
    );
    expect(batchLocs[0].values).toEqual([
      ["Opening Stock", 4, "Shelf A1"],
      ["Opening Stock 2", 6, "Shelf B2"],
    ]);

    const noopRun = await importProductRows([{ name: "Amoxil", location: "shelf b2", sellingPrice: 500 }]);
    expect(noopRun).toEqual({ created: 0, updated: 0, skipped: [], stockAdjusted: 0 });

    const updateRun = await importProductRows([{ name: "Amoxil", location: "Shelf C3", sellingPrice: 500 }]);
    expect(updateRun).toEqual({ created: 0, updated: 1, skipped: [], stockAdjusted: 0 });
    expect(db.exec(`SELECT location FROM products WHERE name = 'amoxil' AND _deleted = 0`)[0].values[0][0]).toBe("Shelf C3");
  });
});
