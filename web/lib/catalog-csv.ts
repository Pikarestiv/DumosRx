import { CATALOG_EXPORT_PRICE_COLUMNS, catalogExportCell, type CatalogExportRow } from "@/lib/catalog-export";

const BOM = "﻿";
const CRLF = "\r\n";

const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;

const field = (column: string, value: string | number | null) => {
  if (value === null) return "";
  if (typeof value === "number") return CATALOG_EXPORT_PRICE_COLUMNS.has(column) ? value.toFixed(2) : String(value);
  return quote(value);
};

export function buildCatalogCsv(columns: string[], rows: CatalogExportRow[]): Blob {
  const lines = [columns.map(quote).join(","), ...rows.map((row) => columns.map((column) => field(column, catalogExportCell(column, row[column]))).join(","))];
  return new Blob([BOM, lines.join(CRLF), CRLF], { type: "text/csv;charset=utf-8" });
}
