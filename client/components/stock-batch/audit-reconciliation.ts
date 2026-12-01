import type { AuditItem } from "./stock-audits";
import type { ProductWithDetails } from "@/lib/types/product";
import { parseProductLocations } from "@/lib/utils/product-locations";
import { isAuditItemCounted } from "./audit-derivations";

function parseBatchNumbers(csv?: string | null): string[] {
  if (!csv) return [];
  return csv
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function sameStringList(a?: string[], b?: string[]): boolean {
  const left = a ?? [];
  const right = b ?? [];
  if (left.length !== right.length) return false;
  return left.every((val, idx) => val === right[idx]);
}

export function toAuditItem(p: ProductWithDetails): AuditItem {
  const locations = parseProductLocations(p.location, p.batch_locations);
  const batchNumbers = parseBatchNumbers(p.all_batch_numbers ?? p.batch_number);
  const unitsPerBulk = Number(p.units_per_bulk) > 1 ? Number(p.units_per_bulk) : undefined;
  const activeBatchCount = Number(p.active_batch_count) || 0;
  const lastBoughtPrice =
    activeBatchCount >= 2 && p.last_bought_price != null && Number(p.last_bought_price) > 0
      ? Number(p.last_bought_price)
      : undefined;
  return {
    id: p.id,
    name: p.name,
    sku: p.barcode || `SKU-${p.id.substring(0, 6)}`,
    ...(batchNumbers.length > 0 ? { batchNumbers } : {}),
    ...(locations.length > 0 ? { locations } : {}),
    ...(p.base_unit ? { baseUnit: p.base_unit } : {}),
    ...(p.bulk_unit ? { bulkUnit: p.bulk_unit } : {}),
    ...(unitsPerBulk ? { unitsPerBulk } : {}),
    ...(lastBoughtPrice !== undefined ? { lastBoughtPrice, activeBatchCount } : {}),
    category: p.category_name || "Uncategorized",
    systemQty: p.stock_quantity || 0,
    costPrice: p.cost_price ?? undefined,
    sellingPrice: p.selling_price ?? undefined,
    countedQty: undefined,
    countedCostPrice: p.cost_price ?? undefined,
    countedSellingPrice: p.selling_price ?? undefined,
    lastAuditedAt: p.last_audited_at ?? null,
  };
}

export function reconcileAuditDraftWithCatalog(
  draftItems: AuditItem[],
  liveProducts: ProductWithDetails[],
): AuditItem[] {
  if (draftItems.length === 0 || liveProducts.length === 0) return draftItems;

  const liveById = new Map<string, ProductWithDetails>(
    liveProducts.map((p) => [p.id, p]),
  );
  let changed = false;
  const next: AuditItem[] = [];

  for (const item of draftItems) {
    const live = liveById.get(item.id);
    if (!live) {
      if (!isAuditItemCounted(item)) {
        changed = true;
        continue;
      }
      if (!item.isDeleted) {
        changed = true;
        next.push({ ...item, isDeleted: true });
      } else {
        next.push(item);
      }
      continue;
    }

    const freshLastAudited = live.last_audited_at ?? null;
    const freshCost = live.cost_price ?? undefined;
    const freshSelling = live.selling_price ?? undefined;
    const freshSku = live.barcode || `SKU-${live.id.substring(0, 6)}`;
    const freshBatches = parseBatchNumbers(live.all_batch_numbers ?? live.batch_number);
    const freshLocations = parseProductLocations(live.location, live.batch_locations);
    const freshBaseUnit = live.base_unit || undefined;
    const freshBulkUnit = live.bulk_unit || undefined;
    const freshUnitsPerBulk =
      Number(live.units_per_bulk) > 1 ? Number(live.units_per_bulk) : undefined;
    const freshCat = live.category_name || "Uncategorized";
    const isCounted = isAuditItemCounted(item);

    if (item.isDeleted) {
      changed = true;
      next.push({
        ...item,
        isDeleted: false,
        lastAuditedAt: freshLastAudited,
      });
      continue;
    }

    if (!isCounted) {
      const freshSystemQty = live.stock_quantity || 0;
      if (
        item.lastAuditedAt !== freshLastAudited ||
        item.systemQty !== freshSystemQty ||
        item.costPrice !== freshCost ||
        item.sellingPrice !== freshSelling ||
        item.sku !== freshSku ||
        !sameStringList(item.batchNumbers, freshBatches) ||
        !sameStringList(item.locations, freshLocations) ||
        item.baseUnit !== freshBaseUnit ||
        item.bulkUnit !== freshBulkUnit ||
        item.unitsPerBulk !== freshUnitsPerBulk ||
        item.category !== freshCat ||
        item.name !== live.name
      ) {
        changed = true;
        next.push({
          ...item,
          name: live.name,
          sku: freshSku,
          batchNumbers: freshBatches.length > 0 ? freshBatches : undefined,
          locations: freshLocations.length > 0 ? freshLocations : undefined,
          baseUnit: freshBaseUnit,
          bulkUnit: freshBulkUnit,
          unitsPerBulk: freshUnitsPerBulk,
          category: freshCat,
          systemQty: freshSystemQty,
          costPrice: freshCost,
          sellingPrice: freshSelling,
          countedCostPrice: freshCost,
          countedSellingPrice: freshSelling,
          lastAuditedAt: freshLastAudited,
        });
      } else {
        next.push(item);
      }
    } else {
      const hadCustomCountedCost =
        item.countedCostPrice !== undefined && item.countedCostPrice !== item.costPrice;
      const hadCustomCountedSelling =
        item.countedSellingPrice !== undefined && item.countedSellingPrice !== item.sellingPrice;
      const nextCountedCost = hadCustomCountedCost ? item.countedCostPrice : freshCost;
      const nextCountedSelling = hadCustomCountedSelling ? item.countedSellingPrice : freshSelling;

      if (
        item.lastAuditedAt !== freshLastAudited ||
        item.costPrice !== freshCost ||
        item.sellingPrice !== freshSelling ||
        item.countedCostPrice !== nextCountedCost ||
        item.countedSellingPrice !== nextCountedSelling ||
        item.name !== live.name ||
        item.sku !== freshSku ||
        !sameStringList(item.batchNumbers, freshBatches) ||
        !sameStringList(item.locations, freshLocations) ||
        item.baseUnit !== freshBaseUnit ||
        item.bulkUnit !== freshBulkUnit ||
        item.unitsPerBulk !== freshUnitsPerBulk ||
        item.category !== freshCat
      ) {
        changed = true;
        next.push({
          ...item,
          name: live.name,
          sku: freshSku,
          batchNumbers: freshBatches.length > 0 ? freshBatches : undefined,
          locations: freshLocations.length > 0 ? freshLocations : undefined,
          baseUnit: freshBaseUnit,
          bulkUnit: freshBulkUnit,
          unitsPerBulk: freshUnitsPerBulk,
          category: freshCat,
          costPrice: freshCost,
          sellingPrice: freshSelling,
          countedCostPrice: nextCountedCost,
          countedSellingPrice: nextCountedSelling,
          lastAuditedAt: freshLastAudited,
        });
      } else {
        next.push(item);
      }
    }
  }

  const draftIds = new Set(draftItems.map((i) => i.id));
  for (const product of liveProducts) {
    if (!draftIds.has(product.id)) {
      changed = true;
      next.push(toAuditItem(product));
    }
  }

  return changed ? next : draftItems;
}
