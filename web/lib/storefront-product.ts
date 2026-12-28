import type { MessageKey, MessageVars } from "@/lib/storefront-i18n";
import type { StorefrontProduct } from "@/lib/types/storefront";

export const LOW_STOCK_THRESHOLD = 5;

export type StockHint = { kind: "unknown" } | { kind: "in" } | { kind: "low"; left: number } | { kind: "out" };

export const SIZE_SEPARATOR = " – ";

export function nameWithSize(name: string, size: string | null | undefined, storeType: string | null | undefined): string {
  const trimmed = size?.trim();
  return storeType === "pharmacy" || !trimmed ? name : `${name}${SIZE_SEPARATOR}${trimmed}`;
}

export function stockHint(product: Pick<StorefrontProduct, "stock_quantity" | "in_stock" | "is_available">): StockHint {
  const { stock_quantity: quantity, in_stock: inStock } = product;
  if (product.is_available === false) return { kind: "out" };
  if (typeof quantity === "number") {
    if (quantity <= 0) return { kind: "out" };
    return quantity <= LOW_STOCK_THRESHOLD ? { kind: "low", left: Math.floor(quantity) || 1 } : { kind: "in" };
  }
  if (inStock === false) return { kind: "out" };
  return inStock ? { kind: "in" } : { kind: "unknown" };
}

export function stockHintLabel(
  t: (key: MessageKey, vars?: MessageVars) => string,
  hint: StockHint,
  storeType: string | null | undefined,
  unavailable: boolean,
): string {
  const isRestaurant = storeType === "restaurant";
  if (hint.kind === "in") return t(isRestaurant ? "stock.in.restaurant" : "stock.in");
  if (hint.kind === "low") return t("stock.low", { count: hint.left });
  if (hint.kind === "out" && isRestaurant) return t("stock.out.restaurant");
  if (hint.kind === "out") return t(unavailable ? "stock.unavailable" : "stock.out");
  return "";
}

export function isPriceOnRequest(price: string | number | null | undefined): boolean {
  const amount = typeof price === "number" ? price : parseFloat(String(price ?? ""));
  return !Number.isFinite(amount) || amount <= 0;
}

export function storefrontItemKey(product: StorefrontProduct): string {
  if (!product.sizes?.length) return product.id;
  return `dish:${product.variant_group ?? product.sizes.map((size) => size.id).sort()[0]}`;
}

export function isOrderableSize(size: StorefrontProduct): boolean {
  return stockHint(size).kind !== "out" && !isPriceOnRequest(size.selling_price);
}

export function whatsappLink(number: string | null | undefined, message?: string): string | null {
  const digits = (number ?? "").replace(/\D/g, "");
  if (digits === "") return null;
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}

export function phoneLink(number: string | null | undefined): string | null {
  const digits = (number ?? "").replace(/[^\d+]/g, "");
  return digits === "" ? null : `tel:${digits}`;
}

export function withoutStock(product: StorefrontProduct): StorefrontProduct {
  const rest = { ...product };
  delete rest.stock_quantity;
  delete rest.in_stock;
  if (rest.sizes) rest.sizes = rest.sizes.map(withoutStock);
  return rest;
}
