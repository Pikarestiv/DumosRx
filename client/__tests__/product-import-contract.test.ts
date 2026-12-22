import { describe, it, expect } from "vitest";
import {
  detectColumnMapping,
  mapRowWithIssues,
  parseExpiryDate,
  parseSpreadsheetFile,
  parseWorkbookSheet,
  readWorkbookFile,
} from "@/lib/utils/product-import-export";
import { buildImportPlan } from "@/lib/product-import/import-plan";
import { buildLedgerXlsx, LEDGER_HEADERS } from "./fixtures/ledger-import-fixture";

describe("spreadsheet contract (Phase 3)", () => {
  it("reads the ledger XLSX with UTC date cells, skipped blank rows, and exact Excel sheetRows", async () => {
    const buffer = await buildLedgerXlsx();
    const file = new File([buffer], "ledger.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const wb = await readWorkbookFile(file);
    const parsed = parseWorkbookSheet(wb, "Inventory");

    const mapping = detectColumnMapping(parsed.headers);
    expect(mapping["Size"]).toBe("strength");
    expect(mapping["Shelf"]).toBe("location");
    expect(mapping["Original expiry text"]).toBe("ignore");
    expect(mapping["Source Folder"]).toBe("ignore");
    expect(mapping["Source Image"]).toBe("ignore");
    expect(mapping["Needs Review"]).toBe("ignore");
    expect(mapping["Comments"]).toBe("ignore");
    expect(mapping["S/N"]).toBe("ignore");

    // Two blank rows at fixture indices 10 and 45 => Excel rows 12 and 47 are skipped.
    expect(parsed.sheetRows).not.toContain(12);
    expect(parsed.sheetRows).not.toContain(47);
    expect(parsed.sheetRows[0]).toBe(2);
    expect(parsed.sheetRows.length).toBe(parsed.rows.length);

    const mapped = parsed.rows.map((r, i) => mapRowWithIssues(r, mapping, parsed.sheetRows[i]));
    const badExpiryIssues = mapped.flatMap((m) => m.issues).filter((i) => i.field === "expiry_date");
    expect(badExpiryIssues.map((i) => i.rawValue)).toEqual(["13/2026", "2O27", "01/05/27"]);
  });

  it("assigns accurate sheetRows for CSV with quoted multi-line fields", async () => {
    const csv = [
      "Product Name,Stock Quantity",
      '"Item One\n(500mg)",5',
      '"Item Two",10',
    ].join("\n");
    const file = new File([csv], "multiline.csv", { type: "text/csv" });
    const parsed = await parseSpreadsheetFile(file);
    expect(parsed.sheetRows).toEqual([2, 3]);
    expect(parsed.rows).toHaveLength(2);
  });

  it("validates accepted and rejected expiry dates including leap-year boundaries", () => {
    expect(parseExpiryDate("29/02/2028")).toBe("2028-02-29");
    expect(parseExpiryDate("29/02/2027")).toBeUndefined();
    expect(parseExpiryDate("15-06-2029")).toBe("2029-06-15");
    expect(parseExpiryDate("15.06.2029")).toBe("2029-06-15");
    expect(parseExpiryDate("06/2029")).toBe("2029-06-01");
    expect(parseExpiryDate("06-2029")).toBe("2029-06-01");
    expect(parseExpiryDate("2029-06-15")).toBe("2029-06-15");
    expect(parseExpiryDate("01/05/27")).toBeUndefined();
    expect(parseExpiryDate("31/02/2027")).toBeUndefined();
    expect(parseExpiryDate("13/2026")).toBeUndefined();
    expect(parseExpiryDate("46123")).toBeUndefined();
  });

  it("flags fractional quantities, scientific-notation barcodes, and over-100-char lots", () => {
    const mapping = detectColumnMapping([
      ...LEDGER_HEADERS,
      "Batch / Lot Number",
    ]);
    expect(mapping["Batch / Lot Number"]).toBe("batch_number");

    const { row, issues } = mapRowWithIssues(
      {
        "Product Name": "Test Med",
        "Stock Quantity": "2.5",
        Barcode: "1.23e+12",
        "Batch / Lot Number": "L".repeat(101),
      },
      mapping,
      4,
    );

    expect(row).not.toBeNull();
    expect(row?.quantity).toBeUndefined();
    expect(row?.barcode).toBeUndefined();
    expect(row?.batchNumber).toBeUndefined();
    expect(issues.map((i) => i.field).sort()).toEqual(["barcode", "batch_number", "quantity"]);
  });

  it("uses lot names verbatim, dedupes case-insensitively, skips Opening Stock 2 when claimed by a lot, and blocks lot+expiry mismatch", () => {
    const plan = buildImportPlan(
      [
        { sheetRow: 2, row: { name: "Amoxil", quantity: 5, expiryDate: "2028-01-01" } },
        { sheetRow: 3, row: { name: "Amoxil", quantity: 4, expiryDate: "2029-01-01", batchNumber: "Opening Stock 2" } },
        { sheetRow: 4, row: { name: "Amoxil", quantity: 6, expiryDate: "2030-01-01" } },
      ],
      [],
      { hasLotColumn: true },
    );

    expect(plan.lines[0].batches.map((b) => b.batchNumber)).toEqual([
      "Opening Stock",
      "Opening Stock 2",
      "Opening Stock 3",
    ]);

    const conflictPlan = buildImportPlan(
      [
        { sheetRow: 2, row: { name: "Amoxil", quantity: 5, expiryDate: "2028-01-01", batchNumber: "LOT-A" } },
        { sheetRow: 3, row: { name: "Amoxil", quantity: 5, expiryDate: "2029-01-01", batchNumber: "lot-a" } },
      ],
      [],
      { hasLotColumn: true },
    );
    expect(conflictPlan.lines[0].action).toBe("conflict");
  });

  it("auto-maps shelf and location headers to location and flags over-255-char values", () => {
    for (const header of ["Shelf", "Location", "Shelf / Location", "Location / Shelf", "Shelf Location", "Storage Location", "Bin", "Aisle", "Rack"]) {
      const mapping = detectColumnMapping(["Product Name", header]);
      expect(mapping[header]).toBe("location");
      const { row } = mapRowWithIssues({ "Product Name": "Amoxil", [header]: "  Bay B2 " }, mapping, 2);
      expect(row?.location).toBe("Bay B2");
    }

    const mapping = detectColumnMapping(["Product Name", "Shelf"]);
    const { row, issues } = mapRowWithIssues({ "Product Name": "Amoxil", Shelf: "S".repeat(256) }, mapping, 3);
    expect(row?.location).toBeUndefined();
    expect(issues.map((i) => i.field)).toEqual(["location"]);

    const lotPlan = buildImportPlan(
      [
        { sheetRow: 2, row: { name: "Amoxil", quantity: 3, batchNumber: "L1", location: "Shelf A1" } },
        { sheetRow: 3, row: { name: "Amoxil", quantity: 4, batchNumber: "l1", location: "shelf a1" } },
      ],
      [],
      { hasLotColumn: true },
    );
    expect(lotPlan.lines[0].conflicts).toEqual([]);
  });
});
