import type { ProductWithDetails } from "@/lib/types/product";
import type { AuditItem } from "./stock-audits";

export interface AuditSyncQtyChange {
  id: string;
  name: string;
  beforeQty: number;
  afterQty: number;
}

export interface AuditSyncSummary {
  totalChanges: number;
  addedCount: number;
  removedCount: number;
  changes: AuditSyncQtyChange[];
  message: string;
}

export function snapshotCatalogQuantities(
  products: ProductWithDetails[],
): Map<string, { name: string; qty: number }> {
  return new Map(
    products.map((product) => [
      product.id,
      { name: product.name, qty: Number(product.stock_quantity) || 0 },
    ]),
  );
}

export function computeAuditSyncSummary(
  before: Map<string, { name: string; qty: number }>,
  after: ProductWithDetails[],
): AuditSyncSummary {
  const changes: AuditSyncQtyChange[] = [];
  let addedCount = 0;
  const afterIds = new Set<string>();

  for (const product of after) {
    afterIds.add(product.id);
    const prev = before.get(product.id);
    const nextQty = Number(product.stock_quantity) || 0;
    if (!prev) {
      addedCount += 1;
      continue;
    }
    if (prev.qty !== nextQty) {
      changes.push({
        id: product.id,
        name: product.name,
        beforeQty: prev.qty,
        afterQty: nextQty,
      });
    }
  }

  let removedCount = 0;
  for (const prevId of before.keys()) {
    if (!afterIds.has(prevId)) removedCount += 1;
  }

  const totalChanges = changes.length + addedCount + removedCount;
  if (totalChanges === 0) {
    return {
      totalChanges: 0,
      addedCount: 0,
      removedCount: 0,
      changes: [],
      message: "Latest stock synced. No stock quantities changed.",
    };
  }

  const parts: string[] = [];
  if (changes.length > 0) {
    const preview = changes
      .slice(0, 3)
      .map((c) => `${c.name} (${c.beforeQty} → ${c.afterQty})`)
      .join(", ");
    const extra = changes.length > 3 ? ` +${changes.length - 3} more` : "";
    parts.push(`${changes.length} stock qty updated: ${preview}${extra}`);
  }
  if (addedCount > 0) {
    parts.push(
      `${addedCount} new ${addedCount === 1 ? "item" : "items"} added`,
    );
  }
  if (removedCount > 0) {
    parts.push(
      `${removedCount} ${removedCount === 1 ? "item" : "items"} removed`,
    );
  }

  return {
    totalChanges,
    addedCount,
    removedCount,
    changes,
    message: `Latest stock synced — ${parts.join("; ")}.`,
  };
}

export function rebaseCountsEnteredDuringSync(
  items: AuditItem[],
  afterProducts: ProductWithDetails[],
  countedDuringSyncIds: ReadonlySet<string>,
): AuditItem[] {
  if (countedDuringSyncIds.size === 0) return items;
  const liveQtyById = new Map(
    afterProducts.map((p) => [p.id, Number(p.stock_quantity) || 0]),
  );
  let changed = false;
  const next = items.map((item) => {
    if (!countedDuringSyncIds.has(item.id)) return item;
    const freshQty = liveQtyById.get(item.id);
    if (
      freshQty === undefined ||
      (item.systemQty === freshQty && item.baselineQty === freshQty)
    ) {
      return item;
    }
    changed = true;
    const matchedPreviousTick =
      item.counted === true && item.countedQty === item.systemQty;
    return {
      ...item,
      systemQty: freshQty,
      baselineQty: freshQty,
      countedQty: matchedPreviousTick ? freshQty : item.countedQty,
    };
  });
  return changed ? next : items;
}
