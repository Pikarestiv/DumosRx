import { normalise } from "@/lib/utils/duplicate-product";
import type { ProductImportRow } from "@/lib/utils/product-import-export";
import type { FieldConflict, PlanBatch, PlannedRowInput } from "./types";

export function buildExactCopySignature(row: ProductImportRow): string {
  const rowWithBatch = row as ProductImportRow & { batchNumber?: string };
  return JSON.stringify([
    normalise(row.name),
    normalise(row.category) || null,
    normalise(row.strength) || null,
    row.barcode?.trim() || null,
    row.costPrice ?? null,
    row.sellingPrice ?? null,
    row.quantity ?? null,
    row.expiryDate ?? null,
    normalise(row.supplier) || null,
    row.reorderLevel ?? null,
    row.maxStockLevel ?? null,
    row.showOnline ?? null,
    normalise(row.location) || null,
    rowWithBatch.batchNumber?.trim().toLowerCase() || null,
  ]);
}

function getLotKey(row: ProductImportRow): string | null {
  const lot = (row as ProductImportRow & { batchNumber?: string }).batchNumber?.trim();
  return lot ? lot.slice(0, 100) : null;
}

export function batchKeyForRow(row: ProductImportRow, hasLotColumn: boolean): string {
  if (hasLotColumn) {
    const lot = getLotKey(row);
    if (lot) return `lot::${lot.toLowerCase()}::${row.expiryDate ?? ""}`;
  }
  return `nolot::${row.expiryDate ?? ""}::${row.costPrice ?? ""}::${normalise(row.supplier) || ""}::${normalise(row.location) || ""}`;
}

export function assignBatchNumbers(
  batches: (Omit<PlanBatch, "batchNumber"> & { lotNumber?: string | null })[],
): PlanBatch[] {
  const sorted = [...batches].sort((a, b) => {
    const expA = a.expiryDate ?? "\uffff";
    const expB = b.expiryDate ?? "\uffff";
    if (expA !== expB) return expA.localeCompare(expB);
    return (a.sheetRows[0] ?? 0) - (b.sheetRows[0] ?? 0);
  });

  const used = new Set<string>();
  const resolvedNames = new Map<number, string>();

  sorted.forEach((batch, idx) => {
    const lot = batch.lotNumber?.trim().slice(0, 100);
    if (lot) {
      used.add(lot.toLowerCase());
      resolvedNames.set(idx, lot);
    }
  });

  let counter = 1;
  return sorted.map((batch, idx) => {
    let batchNumber = resolvedNames.get(idx);
    if (!batchNumber) {
      while (true) {
        const candidate = counter === 1 ? "Opening Stock" : `Opening Stock ${counter}`;
        counter++;
        if (!used.has(candidate.toLowerCase())) {
          used.add(candidate.toLowerCase());
          batchNumber = candidate;
          break;
        }
      }
    }
    return {
      sheetRows: batch.sheetRows,
      quantity: batch.quantity,
      expiryDate: batch.expiryDate,
      costPrice: batch.costPrice,
      supplier: batch.supplier,
      location: batch.location ?? null,
      batchNumber,
      merged: batch.merged,
    };
  });
}

export function buildGroupBatches(
  groupRows: PlannedRowInput[],
  hasLotColumn: boolean,
  lineChoices?: Map<string, unknown>,
): { batches: PlanBatch[]; blocking: string | null; notices: string[]; lotConflicts: FieldConflict[] } {
  const notices: string[] = [];
  const lotConflicts: FieldConflict[] = [];

  if (hasLotColumn) {
    const expiryByLot = new Map<string, Set<string>>();
    for (const item of groupRows) {
      const lot = getLotKey(item.row);
      if (!lot) continue;
      const key = lot.toLowerCase();
      const set = expiryByLot.get(key) ?? new Set<string>();
      set.add(item.row.expiryDate ?? "");
      expiryByLot.set(key, set);
    }
    for (const [lotKey, expiries] of expiryByLot.entries()) {
      if (expiries.size > 1) {
        return {
          batches: [],
          blocking: `lot "${lotKey}" has differing expiry dates`,
          notices,
          lotConflicts,
        };
      }
    }
  }

  const buckets = new Map<string, PlannedRowInput[]>();
  for (const item of groupRows) {
    const qty = item.row.quantity;
    if (qty === undefined || qty <= 0 || !Number.isInteger(qty)) continue;
    const key = batchKeyForRow(item.row, hasLotColumn);
    const list = buckets.get(key) ?? [];
    list.push(item);
    buckets.set(key, list);
  }

  const rawBatches: (Omit<PlanBatch, "batchNumber"> & { lotNumber?: string | null })[] = [];
  for (const items of buckets.values()) {
    const first = items[0];
    const lot = hasLotColumn ? getLotKey(first.row) : null;
    const merged = items.length > 1;
    if (merged) {
      notices.push(`same batch listed ${items.length} times, summed`);
    }

    let costPrice: number | null = first.row.costPrice ?? null;
    let supplier: string | null = first.row.supplier?.trim() || null;
    let location: string | null = first.row.location?.trim() || null;

    if (lot) {
      const lotId = lot.toLowerCase();
      const costKey = `cost_price::${lotId}`;
      const costs = [...new Set(items.map((i) => i.row.costPrice).filter((v): v is number => v !== undefined))];
      if (costs.length > 1) {
        const chosen = lineChoices?.get(costKey) ?? lineChoices?.get("cost_price") ?? costs[0];
        costPrice = Number(chosen);
        lotConflicts.push({ field: "cost_price", choiceKey: costKey, values: costs, chosen });
      } else if (costs.length === 1) {
        costPrice = costs[0];
      }

      const supKey = `supplier::${lotId}`;
      const suppliers = [...new Set(items.map((i) => i.row.supplier?.trim()).filter((v): v is string => Boolean(v)))];
      if (suppliers.length > 1) {
        const chosen = lineChoices?.get(supKey) ?? lineChoices?.get("supplier") ?? suppliers[0];
        supplier = String(chosen);
        lotConflicts.push({ field: "supplier", choiceKey: supKey, values: suppliers, chosen });
      } else if (suppliers.length === 1) {
        supplier = suppliers[0];
      }

      const locKey = `location::${lotId}`;
      const locMap = new Map<string, string>();
      for (const item of items) {
        const loc = item.row.location?.trim();
        if (loc && !locMap.has(normalise(loc))) locMap.set(normalise(loc), loc);
      }
      const locations = [...locMap.values()];
      if (locations.length > 1) {
        const chosen = lineChoices?.get(locKey) ?? lineChoices?.get("location") ?? locations[0];
        location = String(chosen);
        lotConflicts.push({ field: "location", choiceKey: locKey, values: locations, chosen });
      } else if (locations.length === 1) {
        location = locations[0];
      }
    }

    rawBatches.push({
      sheetRows: items.map((i) => i.sheetRow),
      quantity: items.reduce((sum, i) => sum + (i.row.quantity ?? 0), 0),
      expiryDate: first.row.expiryDate ?? null,
      costPrice,
      supplier,
      location,
      merged,
      lotNumber: lot,
    });
  }

  return {
    batches: assignBatchNumbers(rawBatches),
    blocking: null,
    notices,
    lotConflicts,
  };
}
