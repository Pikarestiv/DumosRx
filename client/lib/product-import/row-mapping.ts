import type { CellIssue } from "@/lib/product-import/types";
import {
  parseBooleanValue,
  parseExpiryDate,
  parseNumericValue,
  type ColumnMapping,
  type ProductImportRow,
} from "@/lib/utils/product-import-export";

const trimmedOrUndefined = (raw: unknown): string | undefined => {
  const value = String(raw ?? "").trim();
  return value || undefined;
};

const isBlank = (raw: unknown) => raw === null || raw === undefined || String(raw).trim() === "";

export function mapRowWithIssues(
  row: Record<string, unknown>,
  mapping: ColumnMapping,
  sheetRow: number,
): { row: ProductImportRow | null; issues: CellIssue[] } {
  const result: Partial<ProductImportRow> = {};
  const issues: CellIssue[] = [];

  for (const [header, field] of Object.entries(mapping)) {
    if (field === "ignore") continue;
    const raw = row[header];
    switch (field) {
      case "name":
        result.name = String(raw ?? "").trim();
        break;
      case "category":
        result.category = trimmedOrUndefined(raw);
        break;
      case "supplier":
        result.supplier = trimmedOrUndefined(raw);
        break;
      case "barcode": {
        const val = trimmedOrUndefined(raw);
        if (val && /^\d(\.\d+)?e\+\d+$/i.test(val)) {
          issues.push({ sheetRow, field: "barcode", rawValue: val, message: "barcode was converted to a number by Excel" });
        } else {
          result.barcode = val;
        }
        break;
      }
      case "cost_price": {
        const parsed = parseNumericValue(raw);
        if (!isBlank(raw) && parsed === undefined) {
          issues.push({ sheetRow, field: "cost_price", rawValue: String(raw).trim(), message: `Cost '${String(raw).trim()}' invalid, left blank` });
        } else {
          result.costPrice = parsed;
        }
        break;
      }
      case "selling_price": {
        const parsed = parseNumericValue(raw);
        if (!isBlank(raw) && parsed === undefined) {
          issues.push({ sheetRow, field: "selling_price", rawValue: String(raw).trim(), message: `Selling price '${String(raw).trim()}' invalid, left blank` });
        } else {
          result.sellingPrice = parsed;
        }
        break;
      }
      case "quantity": {
        const parsed = parseNumericValue(raw);
        if (!isBlank(raw) && (parsed === undefined || !Number.isInteger(parsed))) {
          issues.push({ sheetRow, field: "quantity", rawValue: String(raw).trim(), message: `Quantity '${String(raw).trim()}' must be a whole number, left blank` });
        } else {
          result.quantity = parsed;
        }
        break;
      }
      case "reorder_level": {
        const parsed = parseNumericValue(raw);
        if (!isBlank(raw) && parsed === undefined) {
          issues.push({ sheetRow, field: "reorder_level", rawValue: String(raw).trim(), message: `Reorder level '${String(raw).trim()}' invalid, left blank` });
        } else {
          result.reorderLevel = parsed;
        }
        break;
      }
      case "max_stock_level": {
        const parsed = parseNumericValue(raw);
        if (!isBlank(raw) && (parsed === undefined || !Number.isInteger(parsed))) {
          issues.push({ sheetRow, field: "max_stock_level", rawValue: String(raw).trim(), message: `Max stock '${String(raw).trim()}' must be a whole number, left blank` });
        } else {
          result.maxStockLevel = parsed;
        }
        break;
      }
      case "show_online": {
        const parsed = parseBooleanValue(raw);
        if (!isBlank(raw) && parsed === undefined) {
          issues.push({ sheetRow, field: "show_online", rawValue: String(raw).trim(), message: `Online visibility '${String(raw).trim()}' unrecognised, left blank` });
        } else {
          result.showOnline = parsed;
        }
        break;
      }
      case "strength":
        result.strength = trimmedOrUndefined(raw);
        break;
      case "location": {
        const val = trimmedOrUndefined(raw);
        if (val && val.length > 255) {
          issues.push({ sheetRow, field: "location", rawValue: val, message: "Shelf / location exceeds 255 characters, left blank" });
        } else {
          result.location = val;
        }
        break;
      }
      case "expiry_date": {
        const parsed = parseExpiryDate(raw);
        if (!isBlank(raw) && parsed === undefined) {
          issues.push({ sheetRow, field: "expiry_date", rawValue: String(raw).trim(), message: `Expiry '${String(raw).trim()}' unreadable, left blank` });
        } else {
          result.expiryDate = parsed;
        }
        break;
      }
      case "batch_number": {
        const val = trimmedOrUndefined(raw);
        if (val && val.length > 100) {
          issues.push({ sheetRow, field: "batch_number", rawValue: val, message: "Batch / lot number exceeds 100 characters, left blank" });
        } else {
          result.batchNumber = val;
        }
        break;
      }
    }
  }
  if (result.maxStockLevel != null && result.reorderLevel != null && result.maxStockLevel < result.reorderLevel) {
    issues.push({ sheetRow, field: "max_stock_level", rawValue: String(result.maxStockLevel), message: `Max stock ${result.maxStockLevel} is below the restock point ${result.reorderLevel}, left blank` });
    result.maxStockLevel = undefined;
  }
  if (!result.name) return { row: null, issues };
  const productName = result.name;
  for (const issue of issues) issue.productName = productName;
  return { row: result as ProductImportRow, issues };
}

/** Returns null (caller reports "skipped: missing name") when the row has no name. */
export function mapRowToProduct(
  row: Record<string, unknown>,
  mapping: ColumnMapping,
): ProductImportRow | null {
  return mapRowWithIssues(row, mapping, 0).row;
}
