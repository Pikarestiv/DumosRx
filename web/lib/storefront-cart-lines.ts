import type { CartAddonItem, CartItem } from "@/lib/store/use-cart-store";

export const isServiceLine = (item: CartItem) => item.kind === "service";

export function getCartProductId(item: Pick<CartItem, "id" | "productId">): string {
  return item.productId || item.id;
}

export function getCartLineId(item: Pick<CartItem, "id" | "lineId">): string {
  return item.lineId || item.id;
}

export function cartAddonSignature(addons?: CartAddonItem[]): string {
  if (!addons || addons.length === 0) return "";
  return [...addons]
    .sort((a, b) => a.productId.localeCompare(b.productId))
    .map((a) => `${a.productId}:${a.perUnitQuantity}`)
    .join("|");
}

export function buildCartLineKey(productId: string, addons?: CartAddonItem[]): string {
  const sig = cartAddonSignature(addons);
  return sig ? `${productId}::${sig}` : productId;
}

export function cartLineUnitTotal(item: CartItem): number {
  const addonsUnit = (item.addons ?? []).reduce(
    (sum, addon) => sum + addon.price * addon.perUnitQuantity,
    0,
  );
  return item.price + addonsUnit;
}

export const checkoutLine = (item: CartItem) =>
  isServiceLine(item) ? { service_id: item.id, quantity: item.quantity } : { product_id: item.id, quantity: item.quantity };
