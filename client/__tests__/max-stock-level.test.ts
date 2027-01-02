import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
  del: vi.fn(() => Promise.resolve(undefined)),
}));

const STORE = "store1";
const OTHER = "store2";

describe("maximum stock level, over-stock alert and the suggested reorder quantity", () => {
  let db: Database;
  let core: typeof import("@/lib/db/core");
  let attention: typeof import("@/lib/db/queries/stock-attention");
  let reports: typeof import("@/lib/db/queries/reports-extended");
  let products: typeof import("@/lib/db/queries/products");
  let catalog: typeof import("@/components/products/catalog-status");
  let types: typeof import("@/components/products/types");
  let saveProduct: typeof import("@/lib/hooks/use-save-product-mutation").saveProductToLocalDb;

  beforeAll(async () => {
    core = await import("@/lib/db/core");
    attention = await import("@/lib/db/queries/stock-attention");
    reports = await import("@/lib/db/queries/reports-extended");
    products = await import("@/lib/db/queries/products");
    catalog = await import("@/components/products/catalog-status");
    types = await import("@/components/products/types");
    ({ saveProductToLocalDb: saveProduct } = await import("@/lib/hooks/use-save-product-mutation"));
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
    db.run("DELETE FROM products; DELETE FROM stock_batches; DELETE FROM sales; DELETE FROM sale_items;");
  });

  const product = (id: string, reorder: number, max: number | null, opts: { store?: string; trackStock?: number | null } = {}) =>
    db.run(
      "INSERT INTO products (id, name, reorder_level, max_stock_level, track_stock, base_unit, store_id, _deleted) VALUES (?, ?, ?, ?, ?, 'Unit', ?, 0)",
      [id, `name ${id}`, reorder, max, opts.trackStock ?? null, opts.store ?? STORE],
    );

  const batch = (id: string, productId: string, qty: number, store = STORE) =>
    db.run(
      "INSERT INTO stock_batches (id, product_id, batch_number, quantity, cost_price, is_active, store_id, _deleted) VALUES (?, ?, ?, ?, 10, 1, ?, 0)",
      [id, productId, id, qty, store],
    );

  const ids = (list: { id: string }[]) => list.map((p) => p.id).sort();

  describe("over-stock attention", () => {
    it("flags only tracked products in this store whose stock is above a maximum that was set", async () => {
      product("over", 10, 20);
      batch("b-over", "over", 21);
      product("at-max", 10, 20);
      batch("b-at-max", "at-max", 20);
      product("no-max", 10, null);
      batch("b-no-max", "no-max", 5000);
      product("zero-max", 0, 0);
      batch("b-zero-max", "zero-max", 1);
      product("untracked", 0, 5, { trackStock: 0 });
      batch("b-untracked", "untracked", 50);
      product("elsewhere", 10, 20, { store: OTHER });
      batch("b-elsewhere", "elsewhere", 99, OTHER);

      const data = await attention.getStockAttention(90);

      expect(ids(data.overStock.products)).toEqual(["over", "zero-max"]);
      expect(ids(data.lowStock.products)).toEqual([]);
      expect(attention.stockAttentionIds(data).overStock).toEqual(new Set(["over", "zero-max"]));
    });

    it("leaves low-stock detection unchanged when a maximum is set", async () => {
      product("low", 10, 40);
      batch("b-low", "low", 4);
      db.run("INSERT INTO sales (id, transaction_number, subtotal, total_amount, store_id, created_at, _deleted) VALUES ('s1', 'T1', 1, 1, ?, ?, 0)", [STORE, new Date().toISOString()]);
      db.run("INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price, total_price) VALUES ('si1', 's1', 'low', 1, 1, 1)");

      const data = await attention.getStockAttention(90);

      expect(ids(data.lowStock.products)).toEqual(["low"]);
      expect(data.overStock.products).toEqual([]);
    });

    it("the catalog over-stock filter lists the same products the alert counts", async () => {
      product("over", 10, 20);
      batch("b-over", "over", 30);
      product("fine", 10, 20);
      batch("b-fine", "fine", 15);

      const data = await attention.getStockAttention(90);
      const rows = (await products.getProductsWithDetails()).map(types.transformProduct);
      const context = { owedByProduct: new Map<string, number>(), duplicateIds: new Set<string>(), attention: attention.stockAttentionIds(data) };

      expect(rows.filter((p) => catalog.matchesCatalogStatus(p, "over_stock", context)).map((p) => p.id)).toEqual(["over"]);
      expect((await import("@/lib/constants/categories")).CATALOG_STATUS_FILTERS).toContain("over_stock");
      expect(catalog.catalogStatusLabel("over_stock", {
        owed: 0, duplicates: 0, missingExpiry: 0, expired: 0, expiring: 0, soldOutOfStock: 0, soldLowStock: 0, overStock: 1,
      })).toBe("Over-stocked (1)");
    });
  });

  describe("low stock & reorder report", () => {
    it("suggests the maximum minus stock on hand, blank when no maximum is set, never negative", async () => {
      product("with-max", 10, 50);
      batch("b-with-max", "with-max", 4);
      product("no-max", 10, null);
      batch("b-no-max", "no-max", 6);
      product("out", 5, 30);
      product("max-below-reorder", 10, 3);
      batch("b-mbr", "max-below-reorder", 8);

      const rows = await reports.fetchLowStockReportData();
      const byProduct = new Map(rows.map((r) => [r.Product, r]));

      expect(byProduct.get("name with-max")).toMatchObject({ "In Stock": 4, "Max Stock": 50, "Suggested Order Qty": 46 });
      expect(byProduct.get("name no-max")).toMatchObject({ "In Stock": 6, "Max Stock": null, "Suggested Order Qty": null });
      expect(byProduct.get("name out")).toMatchObject({ "In Stock": 0, "Max Stock": 30, "Suggested Order Qty": 30 });
      expect(byProduct.get("name max-below-reorder")).toMatchObject({ "Suggested Order Qty": 0 });
    });

    it("exports the Max Stock and Suggested Order Qty columns with a note that open orders are not subtracted", async () => {
      const { REPORT_CONFIG } = await import("@/lib/constants/report-config");
      const { getReportNote } = await import("@/lib/hooks/use-report-export");

      expect(REPORT_CONFIG.low_stock.headers).toEqual(["Product", "Status", "In Stock", "Reorder Level", "Short By", "Max Stock", "Suggested Order Qty", "Unit"]);
      expect(getReportNote("low_stock")).toMatch(/not subtract.*purchase orders/i);
    });
  });

  describe("product form", () => {
    const form = (reorderLevel: number, maxStockLevel: number | null, trackStock = true) =>
      ({ ...types.transformProduct({ id: "p", name: "x" }), reorderLevel, maxStockLevel, trackStock });

    it("rejects a maximum below the restock point and accepts a blank, equal or higher one", async () => {
      const { maxStockLevelError } = await import("@/components/products/add-product-form-state");

      expect(maxStockLevelError(form(10, 9))).toMatch(/at least the restock point \(10\)/);
      expect(maxStockLevelError(form(10, 10))).toBeNull();
      expect(maxStockLevelError(form(10, null))).toBeNull();
      expect(maxStockLevelError(form(0, 0))).toBeNull();
      expect(maxStockLevelError(form(10, 2.5))).toMatch(/whole number/);
      expect(maxStockLevelError(form(10, 5, false))).toBeNull();
    });

    it("round-trips the maximum through save, reload and edit, and saves a cleared one as null", async () => {
      const { buildProductPayload, productFormFromEditing } = await import("@/components/products/add-product-form-state");
      await saveProduct(buildProductPayload({ ...form(10, 60), id: "", name: "Amoxil" }, { id: "p-new" }));

      const [saved] = (await products.getProductsWithDetails()).map(types.transformProduct).filter((p) => p.id === "p-new");
      expect(saved.maxStockLevel).toBe(60);
      expect(productFormFromEditing(saved).maxStockLevel).toBe(60);

      await saveProduct(buildProductPayload({ ...productFormFromEditing(saved), maxStockLevel: null }, { id: "p-new" }));
      const cleared = await core.query<{ max_stock_level: number | null }>("SELECT max_stock_level FROM products WHERE id = 'p-new'");
      expect(cleared[0].max_stock_level).toBeNull();
    });

    it("never writes a negative or fractional maximum to the local database", async () => {
      const { buildProductPayload } = await import("@/components/products/add-product-form-state");
      await saveProduct({ ...buildProductPayload({ ...form(10, 60), name: "A" }, { id: "p-neg" }), max_stock_level: -4 });
      await saveProduct({ ...buildProductPayload({ ...form(10, 60), name: "B" }, { id: "p-frac" }), max_stock_level: 7.5 });

      const rows = await core.query<{ id: string; max_stock_level: number | null }>("SELECT id, max_stock_level FROM products ORDER BY id");
      expect(rows).toEqual([{ id: "p-frac", max_stock_level: null }, { id: "p-neg", max_stock_level: null }]);
    });
  });

  describe("spreadsheet import and export", () => {
    const maxOf = async (name: string) =>
      (await core.query<{ max_stock_level: number | null }>("SELECT max_stock_level FROM products WHERE name = ? COLLATE NOCASE", [name]))[0]?.max_stock_level;

    it("reads a Max Stock column, flags a value that is not a whole number and leaves it blank", async () => {
      const { detectColumnMapping, mapRowWithIssues } = await import("@/lib/utils/product-import-export");
      const mapping = detectColumnMapping(["Product Name", "Max Stock"]);
      expect(mapping["Max Stock"]).toBe("max_stock_level");
      expect(detectColumnMapping(["Maximum Stock"])["Maximum Stock"]).toBe("max_stock_level");

      expect(mapRowWithIssues({ "Product Name": "Amoxil", "Max Stock": "60" }, mapping, 2).row?.maxStockLevel).toBe(60);
      const bad = mapRowWithIssues({ "Product Name": "Amoxil", "Max Stock": "6.5" }, mapping, 3);
      expect(bad.row?.maxStockLevel).toBeUndefined();
      expect(bad.issues.map((i) => i.field)).toEqual(["max_stock_level"]);
    });

    it("refuses a maximum below the restock point on the same row and says why", async () => {
      const { detectColumnMapping, mapRowWithIssues } = await import("@/lib/utils/product-import-export");
      const mapping = detectColumnMapping(["Product Name", "Reorder Level", "Max Stock"]);

      const below = mapRowWithIssues({ "Product Name": "Amoxil", "Reorder Level": "20", "Max Stock": "10" }, mapping, 4);
      expect(below.row?.maxStockLevel).toBeUndefined();
      expect(below.row?.reorderLevel).toBe(20);
      expect(below.issues).toEqual([expect.objectContaining({ field: "max_stock_level", sheetRow: 4, message: expect.stringContaining("restock point") })]);

      const equal = mapRowWithIssues({ "Product Name": "Amoxil", "Reorder Level": "20", "Max Stock": "20" }, mapping, 5);
      expect(equal.row?.maxStockLevel).toBe(20);
      expect(equal.issues).toEqual([]);
    });

    it("never stores a maximum below the restock point, whether the restock point comes from the file or the stored product", async () => {
      const { importProductRows } = await import("@/lib/db/queries/product-import");
      await importProductRows([{ name: "Zinc", sellingPrice: 100, reorderLevel: 20, maxStockLevel: 10 }]);
      expect(await maxOf("Zinc")).toBeNull();

      await importProductRows([{ name: "Amoxil", sellingPrice: 500, reorderLevel: 10, maxStockLevel: 60 }]);
      await importProductRows([{ name: "Amoxil", sellingPrice: 500, maxStockLevel: 5 }]);
      expect(await maxOf("Amoxil")).toBe(60);

      await importProductRows([{ name: "Amoxil", sellingPrice: 500, reorderLevel: 70, maxStockLevel: 80 }]);
      expect(await maxOf("Amoxil")).toBe(80);
    });

    describe("import plan keeps the restock point at or below the maximum and says when it ignores a value", () => {
      const planFor = async (rows: Array<Record<string, unknown>>) => {
        const { loadProductIndex } = await import("@/lib/db/queries/product-import");
        const { buildImportPlan } = await import("@/lib/product-import/import-plan");
        return buildImportPlan(
          rows.map((row, i) => ({ sheetRow: i + 2, row: { name: "Amoxil", ...row } as never })),
          await loadProductIndex(),
          {},
        );
      };
      const seed = async () => {
        const { importProductRows } = await import("@/lib/db/queries/product-import");
        await importProductRows([{ name: "Amoxil", sellingPrice: 500, reorderLevel: 10, maxStockLevel: 30 }]);
      };

      it("ignores an imported restock point above the stored maximum and keeps the stored one", async () => {
        await seed();
        const [line] = (await planFor([{ sellingPrice: 500, reorderLevel: 50 }])).lines;

        expect(line.fields).toMatchObject({ reorder_level: 10, max_stock_level: 30 });
        expect(line.changes.map((c) => c.field)).not.toContain("reorder_level");
        expect(line.notices.join(" ")).toContain("restock point 50 is above the maximum 30");
      });

      it("accepts a restock point and a maximum that arrive together and agree", async () => {
        await seed();
        const [line] = (await planFor([{ sellingPrice: 500, reorderLevel: 50, maxStockLevel: 80 }])).lines;

        expect(line.fields).toMatchObject({ reorder_level: 50, max_stock_level: 80 });
        expect(line.notices).toEqual([]);
      });

      it("leaves a new product's maximum out when it is below the default restock point, and says so", async () => {
        const [line] = (await planFor([{ sellingPrice: 500, maxStockLevel: 5 }])).lines;

        expect(line.fields).toMatchObject({ reorder_level: 10, max_stock_level: null });
        expect(line.notices.join(" ")).toContain("max stock 5 is below the restock point 10");
      });

      it("offers no conflict choice for a maximum that would be ignored", async () => {
        const [line] = (await planFor([
          { sellingPrice: 500, reorderLevel: 10, maxStockLevel: 40 },
          { sellingPrice: 500, maxStockLevel: 5 },
        ])).lines;

        expect(line.conflicts.map((c) => c.field)).not.toContain("max_stock_level");
        expect(line.fields).toMatchObject({ max_stock_level: 40 });
        expect(line.notices.join(" ")).toContain("max stock 5 is below the restock point 10");
      });
    });

    it("creates with the imported maximum, updates it on re-import and keeps it when the cell is blank", async () => {
      const { importProductRows } = await import("@/lib/db/queries/product-import");
      await importProductRows([{ name: "Amoxil", sellingPrice: 500, maxStockLevel: 60 }, { name: "Zinc", sellingPrice: 100 }]);
      expect([await maxOf("Amoxil"), await maxOf("Zinc")]).toEqual([60, null]);

      await importProductRows([{ name: "Amoxil", sellingPrice: 500, maxStockLevel: 80 }]);
      expect(await maxOf("Amoxil")).toBe(80);

      await importProductRows([{ name: "Amoxil", sellingPrice: 500 }]);
      expect(await maxOf("Amoxil")).toBe(80);
    });

    it("exports the maximum under a header the importer maps back, blank when none is set", async () => {
      const { getProductsForExport } = await import("@/lib/db/queries/product-export");
      const { EXPORT_COLUMNS, detectColumnMapping } = await import("@/lib/utils/product-import-export");
      product("with-max", 10, 60);
      product("no-max", 10, null);

      const exported = await getProductsForExport();
      expect(exported.map((p) => p.maxStockLevel)).toEqual(["", 60]);
      const label = EXPORT_COLUMNS.find((c) => c.key === "maxStockLevel")?.label ?? "";
      expect(detectColumnMapping([label])[label]).toBe("max_stock_level");
    });
  });
});
