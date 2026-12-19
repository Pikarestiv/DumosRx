import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";

import {
  detectColumnMapping,
  mapRowToProduct,
  parseExpiryDate,
  parseSpreadsheetFile,
} from "@/lib/utils/product-import-export";

vi.mock("idb-keyval", () => ({
  get: vi.fn(() => Promise.resolve(undefined)),
  set: vi.fn(() => Promise.resolve(undefined)),
}));

describe("parseExpiryDate", () => {
  it.each([
    ["01/04/2028", "2028-04-01"],
    ["28-10-2030", "2030-10-28"],
    ["28.10.2030", "2030-10-28"],
    ["2030-10-28", "2030-10-28"],
    ["10/2028", "2028-10-01"],
    ["4/2028", "2028-04-01"],
    ["  29/02/2028 ", "2028-02-29"],
  ])("reads %s as %s", (raw, expected) => {
    expect(parseExpiryDate(raw)).toBe(expected);
  });

  it("reads a real date cell by its UTC calendar day", () => {
    expect(parseExpiryDate(new Date(Date.UTC(2028, 3, 1)))).toBe("2028-04-01");
  });

  it.each([
    [""],
    [null],
    [undefined],
    ["soon"],
    ["31/04/2028"],
    ["29/02/2027"],
    ["13/2028"],
    ["8/227"],
    ["01/04/28"],
    ["2028"],
    [new Date("not a date")],
  ])("leaves %s undefined rather than guessing", (raw) => {
    expect(parseExpiryDate(raw)).toBeUndefined();
  });
});

describe("expiry column mapping", () => {
  it.each(["Expiry Date", "Expiry", "Expiration Date", "Exp Date"])(
    "auto-detects %s",
    (header) => {
      expect(detectColumnMapping(["Product Name", header])[header]).toBe("expiry_date");
    },
  );

  it("maps a row's expiry cell onto expiryDate", () => {
    const mapping = { Name: "name", Expiry: "expiry_date" } as const;
    expect(mapRowToProduct({ Name: "Panadol", Expiry: "10/2028" }, { ...mapping })?.expiryDate).toBe(
      "2028-10-01",
    );
    expect(mapRowToProduct({ Name: "Panadol", Expiry: "" }, { ...mapping })?.expiryDate).toBeUndefined();
  });
});

describe("importProductRows expiry handling", () => {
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
      DELETE FROM stock_batches; DELETE FROM stock_movements; DELETE FROM _sync_queue;
    `);
  });

  const batchExpiry = (name: string) =>
    db.exec(
      `SELECT sb.expiry_date FROM stock_batches sb JOIN products p ON p.id = sb.product_id WHERE p.name = '${name}'`,
    )[0]?.values[0][0];

  it("stores the expiry on a new product's opening-stock batch", async () => {
    await importProductRows([{ name: "Dated", sellingPrice: 100, quantity: 5, expiryDate: "2028-04-01" }]);

    expect(batchExpiry("dated")).toBe("2028-04-01");
  });

  it("leaves the batch undated when the file gives no expiry", async () => {
    await importProductRows([{ name: "Undated", sellingPrice: 100, quantity: 5 }]);

    expect(batchExpiry("undated")).toBeNull();
  });

  it("imports an .xlsx with real date cells end to end", async () => {
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Products");
    sheet.addRow(["Product Name", "Selling Price", "Stock Quantity", "Expiry Date"]);
    sheet.addRow(["Xlsx Dated", 500, 3, new Date(Date.UTC(2030, 9, 28))]);
    sheet.addRow(["Xlsx Blank", 500, 3, null]);
    const buffer = await workbook.xlsx.writeBuffer();
    const file = new File([buffer], "products.xlsx");

    const parsed = await parseSpreadsheetFile(file);
    const mapping = detectColumnMapping(parsed.headers);
    const rows = parsed.rows.flatMap((r) => mapRowToProduct(r, mapping) ?? []);
    await importProductRows(rows);

    expect(batchExpiry("xlsx dated")).toBe("2030-10-28");
    expect(batchExpiry("xlsx blank")).toBeNull();
  });
});
