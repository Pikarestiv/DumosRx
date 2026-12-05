export interface AttributableSaleItem {
  id: string;
  product_id: string;
  quantity: number;
}

export interface ReturnItemAttributionRow {
  sale_item_id?: string | null;
  product_id: string;
  quantity: number;
}

export function attributeReturnedQuantities<T extends AttributableSaleItem>(
  saleItems: T[],
  returnRows: ReturnItemAttributionRow[],
): Map<string, number> {
  const exactReturned = new Map<string, number>();
  const legacyPool = new Map<string, number>();

  for (const row of returnRows) {
    const qty = Math.max(0, Number(row.quantity || 0));
    if (qty <= 0) continue;
    if (row.sale_item_id) {
      exactReturned.set(row.sale_item_id, (exactReturned.get(row.sale_item_id) ?? 0) + qty);
    } else {
      legacyPool.set(row.product_id, (legacyPool.get(row.product_id) ?? 0) + qty);
    }
  }

  const attributed = new Map<string, number>();
  for (const item of saleItems) {
    const exact = Math.min(item.quantity, exactReturned.get(item.id) ?? 0);
    const capacity = Math.max(0, item.quantity - exact);
    const pool = legacyPool.get(item.product_id) ?? 0;
    const legacyUsed = Math.min(capacity, pool);
    if (legacyUsed > 0) {
      legacyPool.set(item.product_id, pool - legacyUsed);
    }
    attributed.set(item.id, exact + legacyUsed);
  }

  return attributed;
}
