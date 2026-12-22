import { getBatchesForProduct, productTracksStock } from "@/lib/db/queries/inventory";
import type { OnlineOrder } from "@/lib/types/online-order";

export interface OnlineOrderStockGap {
  productId: string;
  productName: string;
  requested: number;
  available: number;
}

export function describeStockGap(gap: OnlineOrderStockGap, canSeeQuantities: boolean): string {
  const shortfall = canSeeQuantities ? `sellable ${gap.available}` : "not enough in stock";
  return `${gap.productName} — ordered ${gap.requested}, ${shortfall}`;
}

// Lines the store cannot actually dispense:
// Rationale: docs/CLIENT_LIB_COMMENTS.md#hooks-use-fulfill-online-order-mutation-ts-L29
export async function findOnlineOrderStockGaps(order: OnlineOrder): Promise<OnlineOrderStockGap[]> {
  const demandedByProduct = new Map<string, { name: string; requested: number }>();
  for (const item of order.items) {
    const existing = demandedByProduct.get(item.product_id);
    if (existing) existing.requested += Number(item.quantity);
    else demandedByProduct.set(item.product_id, { name: item.product?.name || "Unknown product", requested: Number(item.quantity) });
  }

  const gaps: OnlineOrderStockGap[] = [];
  for (const [productId, { name, requested }] of demandedByProduct.entries()) {
    if (!(await productTracksStock(productId))) continue;
    const batches = await getBatchesForProduct(productId);
    const available = batches.reduce((sum, b) => sum + Math.max(0, b.quantity), 0);
    if (available < requested) gaps.push({ productId, productName: name, requested, available });
  }
  return gaps;
}
