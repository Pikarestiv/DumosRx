import { useMutation } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { generateId, query, transaction } from "@/lib/db/core";
import { insert } from "@/lib/db/base-helpers";
import { getBatchesForProduct, productTracksStock, recordSaleItemStock } from "@/lib/db/queries/inventory";
import { getLastPurchaseCost } from "@/lib/db/queries/products";
import type { OnlineOrder } from "@/lib/types/online-order";
import type { StoreType } from "@/lib/constants/store-types";
import { saleLineLabel } from "@/lib/utils/sale-line-label";
import { orderParentLinesFirst } from "@/lib/utils/sale-lines-hierarchy";

interface FulfillOnlineOrderParams {
  order: OnlineOrder;
  storeId?: string;
  cashierId?: string;
  recordShortfallAsOwed?: boolean;
  storeType: StoreType;
}

// Deterministic from order.id (not generateShortId()'s randomness) so a retry after the server leg below fails can recognize its own prior loc…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-fulfill-online-order-mutation-ts-L14
function transactionNumberFor(order: OnlineOrder): string {
  return `ONL-${order.id}`;
}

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
    if (existing) {
      existing.requested += item.quantity;
    } else {
      demandedByProduct.set(item.product_id, {
        name: item.product?.name || "Unknown product",
        requested: item.quantity,
      });
    }
  }

  const gaps: OnlineOrderStockGap[] = [];
  for (const [productId, { name, requested }] of demandedByProduct.entries()) {
    if (!(await productTracksStock(productId))) continue;
    const batches = await getBatchesForProduct(productId);
    const available = batches.reduce((sum, b) => sum + Math.max(0, b.quantity), 0);
    if (available < requested) {
      gaps.push({
        productId,
        productName: name,
        requested,
        available,
      });
    }
  }
  return gaps;
}

// Local-leg-first, and the local leg is one transaction.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#hooks-use-fulfill-online-order-mutation-L53
export function useFulfillOnlineOrderMutation() {
  return useMutation({
    mutationFn: async ({ order, storeId, cashierId, recordShortfallAsOwed, storeType }: FulfillOnlineOrderParams) => {
      const existing = await query<{ id: string }>(
        "SELECT id FROM sales WHERE transaction_number = ?",
        [transactionNumberFor(order)],
      );

      if (existing.length === 0) {
        const saleId = generateId();
        await transaction(() =>
          recordLocalOnlineSale({ order, storeId, cashierId, saleId, recordShortfallAsOwed, storeType }),
        );
      }

      await apiClient.fulfillOnlineOrder(order.id);
    },
  });
}

async function getUntrackedDefaultCost(
  productId: string,
  orderProductCost?: number | string | null,
): Promise<number | null> {
  const rows = await query<{ default_cost_price: number | null }>(
    "SELECT default_cost_price FROM products WHERE id = ? LIMIT 1",
    [productId],
  );
  if (rows.length > 0) {
    return rows[0].default_cost_price != null ? Number(rows[0].default_cost_price) : null;
  }
  return orderProductCost != null && orderProductCost !== ""
    ? Number(orderProductCost)
    : null;
}

async function recordLocalOnlineSale({
  order,
  storeId,
  cashierId,
  saleId,
  recordShortfallAsOwed,
  storeType,
}: FulfillOnlineOrderParams & { saleId: string }): Promise<void> {
  // Written via the standard insert()/update() helpers, not raw execute(), so this gets audit logging and cache invalidation like every other mu…
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-fulfill-online-order-mutation-ts-L76
  await insert("sales", {
    id: saleId,
    store_id: storeId,
    transaction_number: transactionNumberFor(order),
    // NOT NULL with no schema default (unlike tax_amount/discount_total, which default to 0) - online orders carry no separate tax/discount breakd…
    // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-fulfill-online-order-mutation-ts-L93
    subtotal: order.total_amount,
    total_amount: order.total_amount,
    amount_paid: order.total_amount,
    change_given: 0,
    payment_method: order.payment_method,
    payment_status: "completed",
    user_id: cashierId,
    notes: order.customer_name ? `Online order - ${order.customer_name}` : "Online order",
  });

  // Insert each sale_items row and deduct/log the stock it consumed via the same recordSaleItemStock() used by POS checkout (see lib/db/queries/…
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-fulfill-online-order-mutation-ts-L107
  const onlineToSaleItemId = new Map<string, string>();
  const orderedItems = orderParentLinesFirst(order.items, (item) => item.parent_line_id);

  for (const item of orderedItems) {
    const tracksStock = await productTracksStock(item.product_id);
    let costPrice: number | null;
    if (tracksStock) {
      const batches = await getBatchesForProduct(item.product_id);
      const totalQty = batches.reduce((sum, b) => sum + b.quantity, 0);
      costPrice =
        totalQty > 0
          ? batches.reduce((sum, b) => sum + (b.cost_price || 0) * b.quantity, 0) / totalQty
          : await getLastPurchaseCost(item.product_id);
    } else {
      costPrice = await getUntrackedDefaultCost(item.product_id, item.product?.default_cost_price);
    }

    const parentSaleItemId = item.parent_line_id
      ? onlineToSaleItemId.get(item.parent_line_id) ?? null
      : null;

    const saleItemId = await recordSaleItemStock({
      saleId,
      productId: item.product_id,
      quantity: item.quantity,
      unitPrice: item.unit_price,
      costPrice,
      subtotal: item.subtotal,
      cashierId: cashierId ?? null,
      recordShortfallAsOwed,
      productName: item.product ? saleLineLabel(item.product.name, item.product.strength, storeType) : null,
      parentLineId: parentSaleItemId,
    });
    onlineToSaleItemId.set(item.id, saleItemId);
  }

  for (const line of order.service_items ?? []) {
    await insert(
      "sale_services",
      {
        store_id: storeId,
        sale_id: saleId,
        service_id: line.service_id,
        service_name: line.service?.name || "Service",
        quantity: Number(line.quantity),
        unit_price: Number(line.unit_price),
        total_price: Number(line.subtotal),
        notes: null,
      },
      { correlationId: saleId },
    );
  }
}
