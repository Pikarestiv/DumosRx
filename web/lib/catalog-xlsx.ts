import { neutralizeCell } from "@/lib/utils";
import type { CatalogExportRow } from "@/lib/catalog-export";

const PRICE_COLUMNS = new Set(["price_min", "price_avg", "price_max"]);
const COUNT_COLUMNS = new Set(["store_count", "priced_stores"]);
const WIDE_COLUMNS = new Map([["family_id", 38], ["variant_id", 38], ["brand", 32], ["generic_name", 32], ["manufacturer", 28], ["stores", 60]]);
const DEFAULT_WIDTH = 16;

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const cellValue = (column: string, value: CatalogExportRow[string] | undefined): string | number | null => {
  if (value === null || value === undefined || value === "") return null;
  if (PRICE_COLUMNS.has(column) || COUNT_COLUMNS.has(column)) {
    const number = Number(value);
    return Number.isFinite(number) ? number : neutralizeCell(String(value));
  }
  return neutralizeCell(String(value));
};

export async function buildCatalogWorkbook(columns: string[], rows: CatalogExportRow[]): Promise<Blob> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Catalog", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = columns.map((column) => ({
    header: column,
    key: column,
    width: WIDE_COLUMNS.get(column) ?? DEFAULT_WIDTH,
    style: PRICE_COLUMNS.has(column) ? { numFmt: "0.00" } : {},
  }));
  sheet.getRow(1).font = { bold: true };
  if (columns.length > 0) sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  for (const row of rows) sheet.addRow(columns.map((column) => cellValue(column, row[column])));
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: XLSX_TYPE });
}
