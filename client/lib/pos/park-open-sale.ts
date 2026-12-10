import { insert } from "@/lib/db/local-database";
import { generateId } from "@/lib/db/core";
import { usePOSCartStore, clearPOSCartContents, type CartItem, type MarkupType } from "@/lib/hooks/use-pos-cart-store";
import {
  calculateDiscountAmount,
  calculateSubtotal,
  calculateTax,
  calculateTotal,
} from "@/lib/utils/pos-calculations";

interface HeldSaleInput {
  cart: CartItem[];
  total: number;
  discount: number;
  discountType: "fixed" | "percentage";
  customer?: { id: string; first_name: string; last_name: string } | null;
  isResellerSale: boolean;
  markupType: MarkupType | null;
}

export function heldTransactionRow(input: HeldSaleInput) {
  return {
    id: generateId(),
    customer_id: input.customer?.id || null,
    customer_name: input.customer ? `${input.customer.first_name} ${input.customer.last_name}` : "Walk-in Customer",
    items_json: JSON.stringify(input.cart),
    total_amount: input.total,
    discount: input.discount,
    discount_type: input.discountType,
    is_reseller_sale: input.isResellerSale ? 1 : 0,
    markup_type: input.isResellerSale ? input.markupType : null,
    created_at: new Date().toISOString(),
  };
}

export interface OpenSaleSummary {
  itemCount: number;
  total: number;
}

export function openSaleSummary(vatPercentage: number): OpenSaleSummary {
  const { cart, discount, discountType } = usePOSCartStore.getState();
  const subtotal = calculateSubtotal(cart);
  const discountAmount = calculateDiscountAmount(subtotal, discount, discountType);
  const tax = calculateTax(Math.max(0, subtotal - discountAmount), vatPercentage);
  return {
    itemCount: cart.reduce((sum, item) => sum + item.quantity, 0),
    total: calculateTotal(subtotal, tax, discountAmount),
  };
}

export async function parkOpenSale(vatPercentage: number): Promise<void> {
  const { cart, discount, discountType, isResellerSale, markupType } = usePOSCartStore.getState();
  if (cart.length === 0) return;
  const { total } = openSaleSummary(vatPercentage);
  await insert("held_transactions", heldTransactionRow({ cart, total, discount, discountType, isResellerSale, markupType }));
  clearPOSCartContents();
}
