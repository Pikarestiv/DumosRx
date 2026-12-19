import { useCallback } from "react";
import { useStockVisibility } from "@/lib/hooks/use-stock-visibility";
import { getCartLineProductId } from "@/lib/hooks/pos-cart-helpers";
import { isLineAtStockLimit } from "@/lib/pos/scan-pipeline";
import type { CartItem } from "@/lib/hooks/use-pos-cart-store";
import type { POSProduct } from "@/lib/types/product";

export function useCartLineLimitNote(cart: CartItem[], products: POSProduct[], canSellWithoutStock: boolean) {
  const { canSeeQuantities } = useStockVisibility();
  return useCallback(
    (item: CartItem): string | null => {
      if (!isLineAtStockLimit(item, cart, products, canSellWithoutStock)) return null;
      if (!canSeeQuantities) return "No more in stock";
      const stock = products.find((p) => p.id === getCartLineProductId(item))?.stock ?? item.quantity;
      return `Only ${stock} in stock`;
    },
    [cart, products, canSellWithoutStock, canSeeQuantities],
  );
}
