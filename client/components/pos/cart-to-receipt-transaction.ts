import type { CartItem } from "@/lib/hooks/use-pos-cart";
import type { Customer } from "@/lib/types/customer";
import type { ReceiptTransaction } from "./receipt-view";
import type { StoreType } from "@/lib/constants/store-types";
import { saleLineLabel } from "@/lib/utils/sale-line-label";
import { groupParentAndChildLines } from "@/lib/utils/sale-lines-hierarchy";

// Builds a ReceiptTransaction straight from live cart state, for the proforma quote preview/print - no sale exists yet (no…
// Rationale: docs/CLIENT_COMMENTS.md#block-components-pos-cart-to-receipt-transaction-ts-L5
export function cartToReceiptTransaction(
  cart: CartItem[],
  subtotal: number,
  tax: number,
  discount: number,
  total: number,
  selectedCustomer: Customer | null,
  cashier: string,
  storeType: StoreType,
  transactionNumber?: string,
): ReceiptTransaction {
  return {
    id: crypto.randomUUID(),
    transactionNumber,
    transaction_number: transactionNumber,
    date: new Date().toISOString(),
    cashier,
    items: groupParentAndChildLines(
      cart,
      (item) => item.id,
      (item) => item.parent_cart_line_id,
    ).map((item) => ({
      id: item.id,
      parent_line_id: item.parent_cart_line_id ?? null,
      name: item.item_type === "service" ? `${item.name} (Service)` : saleLineLabel(item.name, item.strength, storeType),
      quantity: item.quantity,
      unit_price: item.unit_price,
      subtotal: item.subtotal,
      device_labels: item.unit_picks?.map((p) => p.label).filter((l): l is string => Boolean(l)),
    })),
    customer: selectedCustomer
      ? {
          name: `${selectedCustomer.first_name} ${selectedCustomer.last_name || ""}`.trim(),
          phone: selectedCustomer.phone,
        }
      : null,
    subtotal,
    tax,
    discount,
    total,
    paymentMethod: "",
    amountPaid: 0,
    change: 0,
  };
}
