import { normalise } from "@/lib/utils/duplicate-product";
import type { FieldConflict, PlanLineChange, PlannedRowInput, ProductIndexEntry } from "./types";

function uniqueDefined<T>(values: (T | undefined)[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const v of values) {
    if (v === undefined) continue;
    const key = typeof v === "string" ? normalise(v) : JSON.stringify(v);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  }
  return out;
}

function resolveLastNonBlank<T>(
  field: FieldConflict["field"],
  values: (T | undefined)[],
  lineChoices?: Map<string, unknown>,
  conflicts?: FieldConflict[],
): T | undefined {
  const nonBlank = values.filter((v): v is T => v !== undefined);
  if (nonBlank.length === 0) return undefined;
  const distinct = uniqueDefined(nonBlank);
  const defaultVal = nonBlank[nonBlank.length - 1];
  const chosen = lineChoices?.has(field) ? (lineChoices.get(field) as T) : defaultVal;
  if (distinct.length > 1 && conflicts) {
    conflicts.push({ field, values: distinct, chosen });
  }
  return chosen;
}

export interface ResolvedGroupFields {
  fields: Record<string, unknown>;
  conflicts: FieldConflict[];
  changes: PlanLineChange[];
  notices: string[];
}

export function resolveGroupFields(
  groupRows: PlannedRowInput[],
  existing: ProductIndexEntry | null,
  lineChoices?: Map<string, unknown>,
): ResolvedGroupFields {
  const conflicts: FieldConflict[] = [];
  const sorted = [...groupRows].sort((a, b) => a.sheetRow - b.sheetRow);

  const sellingPrice = resolveLastNonBlank(
    "selling_price",
    sorted.map((r) => r.row.sellingPrice),
    lineChoices,
    conflicts,
  );
  const notices: string[] = [];
  const requestedReorderLevel = resolveLastNonBlank(
    "reorder_level",
    sorted.map((r) => r.row.reorderLevel),
    lineChoices,
    conflicts,
  );
  const restockFloor = requestedReorderLevel ?? existing?.reorderLevel ?? 10;
  const belowRestock = sorted.map((r) => r.row.maxStockLevel).filter((v): v is number => v != null && v < restockFloor);
  if (belowRestock.length > 0) {
    notices.push(`max stock ${belowRestock[belowRestock.length - 1]} is below the restock point ${restockFloor}, left out`);
  }
  const maxStockLevel = resolveLastNonBlank(
    "max_stock_level",
    sorted.map((r) => (r.row.maxStockLevel != null && r.row.maxStockLevel < restockFloor ? undefined : r.row.maxStockLevel)),
    lineChoices,
    conflicts,
  );
  const keptMaxStockLevel = maxStockLevel ?? existing?.maxStockLevel ?? null;
  const restockAboveMax = requestedReorderLevel !== undefined && keptMaxStockLevel !== null && requestedReorderLevel > keptMaxStockLevel;
  if (restockAboveMax) {
    notices.push(`restock point ${requestedReorderLevel} is above the maximum ${keptMaxStockLevel}, left out`);
  }
  const reorderLevel = restockAboveMax ? undefined : requestedReorderLevel;
  const showOnline = resolveLastNonBlank(
    "show_online",
    sorted.map((r) => r.row.showOnline),
    lineChoices,
    conflicts,
  );
  const location = resolveLastNonBlank(
    "location",
    sorted.map((r) => r.row.location?.trim() || undefined),
    lineChoices,
    conflicts,
  );

  const categories = uniqueDefined(sorted.map((r) => r.row.category?.trim() || undefined));
  let category: string | undefined;
  if (existing?.categoryName) {
    category = existing.categoryName;
    if (categories.some((c) => normalise(c) !== normalise(existing.categoryName))) {
      const allCats = uniqueDefined([existing.categoryName, ...categories]);
      const chosen = lineChoices?.has("category") ? String(lineChoices.get("category")) : existing.categoryName;
      category = chosen;
      conflicts.push({ field: "category", values: allCats, chosen });
    }
  } else if (categories.length > 0) {
    const chosen = lineChoices?.has("category") ? String(lineChoices.get("category")) : categories[0];
    category = chosen;
    if (categories.length > 1) {
      conflicts.push({ field: "category", values: categories, chosen });
    }
  }

  const strength = sorted.map((r) => r.row.strength?.trim()).find(Boolean);
  const barcode = sorted.map((r) => r.row.barcode?.trim()).find(Boolean);
  const name = sorted[0].row.name.trim();

  const fields: Record<string, unknown> = {
    name,
    category: category ?? null,
    strength: strength ?? null,
    barcode: barcode ?? null,
    selling_price: sellingPrice ?? (existing ? existing.sellingPrice : 0),
    reorder_level: reorderLevel ?? (existing ? existing.reorderLevel : 10),
    max_stock_level: maxStockLevel ?? existing?.maxStockLevel ?? null,
    show_online: showOnline !== undefined ? (showOnline ? 1 : 0) : (existing ? existing.showOnline : 1),
    location: location ?? (existing ? (existing.location ?? null) : null),
  };

  const changes: PlanLineChange[] = [];
  if (existing) {
    if (sellingPrice !== undefined && sellingPrice !== existing.sellingPrice) {
      changes.push({ field: "selling_price", from: existing.sellingPrice, to: sellingPrice });
    }
    if (reorderLevel !== undefined && reorderLevel !== existing.reorderLevel) {
      changes.push({ field: "reorder_level", from: existing.reorderLevel, to: reorderLevel });
    }
    if (maxStockLevel !== undefined && maxStockLevel !== (existing.maxStockLevel ?? null)) {
      changes.push({ field: "max_stock_level", from: existing.maxStockLevel ?? null, to: maxStockLevel });
    }
    if (showOnline !== undefined) {
      const nextShow = showOnline ? 1 : 0;
      if (nextShow !== existing.showOnline) {
        changes.push({ field: "show_online", from: existing.showOnline, to: nextShow });
      }
    }
    if (!existing.categoryId && category) {
      changes.push({ field: "category", from: null, to: category });
    } else if (
      existing.categoryName &&
      category &&
      normalise(category) !== normalise(existing.categoryName) &&
      lineChoices?.has("category")
    ) {
      changes.push({ field: "category", from: existing.categoryName, to: category });
    }
    if (!existing.barcode && barcode) {
      changes.push({ field: "barcode", from: null, to: barcode });
    }
    if (!existing.strength && strength) {
      changes.push({ field: "strength", from: null, to: strength });
    }
    if (location !== undefined && normalise(location) !== normalise(existing.location)) {
      changes.push({ field: "location", from: existing.location ?? null, to: location });
    }

    const costRows = sorted.map((r) => r.row.costPrice).filter((v): v is number => v !== undefined);
    if (costRows.length === 1 && existing.activeBatchCount === 1 && costRows[0] !== existing.activeBatchCostPrice) {
      changes.push({ field: "cost_price", from: existing.activeBatchCostPrice, to: costRows[0] });
    }
  }

  return { fields, conflicts, changes, notices };
}
