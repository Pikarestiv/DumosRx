import { extractScanMatchCandidates } from "@/lib/utils/gs1-parser";
import {
  applyCartQuantityUpdate,
  getCartLineProductId,
  sumTrackedDemandByProduct,
} from "@/lib/hooks/pos-cart-helpers";
import type { POSProduct } from "@/lib/types/product";
import type { CartItem } from "@/lib/hooks/use-pos-cart-store";

export type ScanSource = "camera" | "hid" | "manual";

export type ScanResolution =
  | { kind: "empty" }
  | { kind: "unknown"; code: string }
  | { kind: "multiple_matches"; code: string; matches: POSProduct[] }
  | { kind: "addon_only"; code: string; product: POSProduct }
  | { kind: "out_of_stock"; code: string; product: POSProduct }
  | { kind: "insufficient_stock"; code: string; product: POSProduct; available: number }
  | { kind: "match"; code: string; product: POSProduct };

export interface ScanCartChange {
  lineId: string;
  delta: number;
  quantity: number;
}

export function findScanMatches(code: string, products: POSProduct[]): POSProduct[] {
  const candidates = new Set(extractScanMatchCandidates(code));
  if (candidates.size === 0) return [];
  return products.filter(
    (p) =>
      (p.barcode ? candidates.has(p.barcode.toLowerCase().trim()) : false) ||
      (p.batch_number ? candidates.has(p.batch_number.toLowerCase().trim()) : false),
  );
}

function stockShortfall(
  product: POSProduct,
  cart: CartItem[],
  canSellWithoutStock: boolean,
): { kind: "out_of_stock" } | { kind: "insufficient_stock"; available: number } | null {
  if (canSellWithoutStock || product.track_stock === false || product.is_available === false) return null;
  const inCart = sumTrackedDemandByProduct(cart).get(product.id) ?? 0;
  if (inCart + 1 <= product.stock) return null;
  if (product.stock > 0) return { kind: "insufficient_stock", available: product.stock };
  const hasSpotLine = cart.some(
    (item) => item.is_spot_sourced && !item.parent_cart_line_id && getCartLineProductId(item) === product.id,
  );
  if (hasSpotLine) return null;
  return inCart === 0 ? { kind: "out_of_stock" } : { kind: "insufficient_stock", available: 0 };
}

export function resolveScan(
  rawCode: string,
  products: POSProduct[],
  cart: CartItem[],
  canSellWithoutStock: boolean,
): ScanResolution {
  const code = rawCode.trim();
  if (!code) return { kind: "empty" };
  const matches = findScanMatches(code, products);
  if (matches.length === 0) return { kind: "unknown", code };
  if (matches.length > 1) return { kind: "multiple_matches", code, matches };
  return resolveProductForCart(matches[0], code, cart, canSellWithoutStock);
}

export function resolveProductForCart(
  product: POSProduct,
  code: string,
  cart: CartItem[],
  canSellWithoutStock: boolean,
): Extract<ScanResolution, { kind: "addon_only" | "out_of_stock" | "insufficient_stock" | "match" }> {
  if (product.is_addon) return { kind: "addon_only", code, product };
  const shortfall = stockShortfall(product, cart, canSellWithoutStock);
  if (shortfall) return { ...shortfall, code, product };
  return { kind: "match", code, product };
}

export function diffScanAdd(before: CartItem[], after: CartItem[]): ScanCartChange | null {
  const previous = new Map(before.map((item) => [item.id, item.quantity] as const));
  for (const item of after) {
    if (item.parent_cart_line_id) continue;
    const delta = item.quantity - (previous.get(item.id) ?? 0);
    if (delta > 0) return { lineId: item.id, delta, quantity: item.quantity };
  }
  return null;
}

export function undoScanAdd(cart: CartItem[], change: ScanCartChange): CartItem[] {
  const current = cart.find((item) => item.id === change.lineId);
  if (!current) return cart;
  const remaining = current.quantity - change.delta;
  if (remaining <= 0) {
    return cart.filter((item) => item.id !== change.lineId && item.parent_cart_line_id !== change.lineId);
  }
  return applyCartQuantityUpdate(cart, change.lineId, remaining);
}

export function isLineAtStockLimit(
  line: CartItem,
  cart: CartItem[],
  products: POSProduct[],
  canSellWithoutStock: boolean,
): boolean {
  if (canSellWithoutStock || line.is_spot_sourced || line.item_type === "service") return false;
  const productId = getCartLineProductId(line);
  const product = products.find((p) => p.id === productId);
  if (!product || product.track_stock === false) return false;
  return (sumTrackedDemandByProduct(cart).get(productId) ?? 0) >= product.stock;
}
