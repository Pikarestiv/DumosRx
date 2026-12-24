import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { neutralizeCell, escapeCsvCell } from "@/lib/utils";
import { catalogExportBody, catalogExportError, catalogExportFileName, describeCatalogFilters } from "@/lib/catalog-export";
import { buildCatalogWorkbook } from "@/lib/catalog-xlsx";
import type { CatalogFilters } from "@/lib/types/admin-catalog";

const filters = (over: Partial<CatalogFilters> = {}): CatalogFilters => ({ search: "", missing: "", status: "active", source: "", page: 3, perPage: 25, ...over });

describe("catalog export helpers", () => {
  it.each(['=HYPERLINK("http://evil","x")', "+1+1", "-2", "@SUM(A1)", "\t=cmd", "\r=cmd", " =cmd", "  +1", "\n=cmd", "\uFEFF=cmd"])("neutralises the hostile cell %j", (value) => {
    expect(neutralizeCell(value)).toBe(`'${value}`);
    expect(escapeCsvCell(value)).toBe(`"'${value.replace(/"/g, '""')}"`);
  });

  it("leaves ordinary text alone and never double-quotes a neutralised value", () => {
    expect(neutralizeCell("Panadol 500mg")).toBe("Panadol 500mg");
    expect(neutralizeCell("a=b")).toBe("a=b");
    expect(neutralizeCell("  Panadol")).toBe("  Panadol");
    expect(neutralizeCell(neutralizeCell("=1"))).toBe("'=1");
  });

  it("stamps file names in UTC without characters a file system rejects", () => {
    expect(catalogExportFileName("xlsx", new Date("2026-12-24T13:05:59Z"))).toBe("dumosrx-catalog-2026-12-24-1305.xlsx");
    expect(catalogExportFileName("csv", new Date("2026-01-02T00:00:00Z"))).toBe("dumosrx-catalog-2026-01-02-0000.csv");
  });

  it("sends only the list filters, nulls for empty ones, and never the page", () => {
    expect(catalogExportBody(filters({ search: "pan", source: "NAFDAC" }), { format: "xlsx", includePriceStats: true, includeStoreNames: false })).toEqual({
      format: "json",
      include_price_stats: true,
      include_store_names: false,
      filters: { search: "pan", missing: null, status: "active", source: "NAFDAC" },
    });
  });

  it("describes the filters in words", () => {
    expect(describeCatalogFilters(filters())).toBe("active");
    expect(describeCatalogFilters(filters({ status: "all", search: "pan", missing: "barcode", source: "Store" }))).toBe("all statuses, matching “pan”, missing a barcode, from store scans");
  });

  it.each([
    [403, "Only a Super Admin can export the catalog."],
    [422, "The export was not accepted. Refresh the page and try again."],
    [429, "Too many exports started. Wait a minute, then try again."],
    [500, "The export failed. Try again."],
    [undefined, "The export failed. Try again."],
  ])("maps status %s to fixed text", (status, text) => {
    expect(catalogExportError({ response: { status, data: { message: "SQLSTATE[42S02] secret" } } })).toBe(text);
  });

  it("builds a workbook with typed prices, neutralised text and an empty price row", async () => {
    const columns = ["brand", "store_count", "currency", "price_min", "price_avg"];
    const blob = await buildCatalogWorkbook(columns, [
      { brand: "=cmd()", store_count: 3, currency: "NGN", price_min: "-5.10", price_avg: "1234.50" },
      { brand: "Panadol", store_count: 0, currency: null, price_min: null, price_avg: null },
      { brand: "\uFEFF =cmd", store_count: 1, currency: "NGN", price_min: -2, price_avg: "-2" },
    ]);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await blob.arrayBuffer());
    const sheet = workbook.getWorksheet("Catalog");
    expect(sheet?.getRow(1).values).toEqual([undefined, ...columns]);
    expect(sheet?.getCell("A2").value).toBe("'=cmd()");
    expect(sheet?.getCell("B2").value).toBe(3);
    expect(sheet?.getCell("D2").value).toBe(-5.1);
    expect(sheet?.getCell("E2").value).toBe(1234.5);
    expect(sheet?.getCell("E2").numFmt).toBe("0.00");
    expect(sheet?.getCell("D3").value).toBeNull();
    expect(sheet?.getCell("A4").value).toBe("'\uFEFF =cmd");
    expect(sheet?.getCell("D4").value).toBe(-2);
    expect(sheet?.getCell("E4").value).toBe(-2);
  });
});
