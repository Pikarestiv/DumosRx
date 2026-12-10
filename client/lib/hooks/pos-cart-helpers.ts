import type { POSProduct as Product } from "@/lib/types/product";
import { roundMoney } from "@/lib/utils/pos-calculations";
import type {
  AddToCartOptions,
  CartItem,
  SelectedAddonInput,
  SpotSourcingConfig,
  SpotSourcingSplitOptions,
} from "./use-pos-cart-store";

export function getCartLineProductId(item: Pick<CartItem, "id" | "product_id">): string {
  return item.product_id || item.id;
}

export function computeAddonSignature(
  addons: ReadonlyArray<{
    product_id: string;
    per_unit_qty: number;
    price_override: number | null;
  }>,
): string {
  if (addons.length === 0) return "";
  return [...addons]
    .sort((a, b) => a.product_id.localeCompare(b.product_id))
    .map((a) => `${a.product_id}:${a.per_unit_qty}:${a.price_override ?? ""}`)
    .join("|");
}

export function getParentAddonSignature(cart: CartItem[], parentLineId: string): string {
  const children = cart
    .filter((item) => item.parent_cart_line_id === parentLineId)
    .map((item) => ({
      product_id: getCartLineProductId(item),
      per_unit_qty: item.per_unit_qty ?? 1,
      price_override: item.price_override ?? null,
    }));
  return computeAddonSignature(children);
}

export function sumTrackedDemandByProduct(
  cart: CartItem[],
  quantityOverrides?: Map<string, number>,
): Map<string, number> {
  const demand = new Map<string, number>();
  for (const item of cart) {
    if (item.item_type === "service" || item.is_spot_sourced) continue;
    const pid = getCartLineProductId(item);
    const qty = quantityOverrides?.get(item.id) ?? item.quantity;
    demand.set(pid, (demand.get(pid) ?? 0) + qty);
  }
  return demand;
}

export function buildChildAddonCartItem(
  parentLineId: string,
  parentQuantity: number,
  addon: SelectedAddonInput,
): CartItem {
  const perUnitQty = Math.max(1, Math.round(addon.per_unit_qty));
  const quantity = perUnitQty * parentQuantity;
  const effectivePrice = Math.max(0, addon.price_override ?? addon.product.unit_price);
  return {
    ...addon.product,
    id: crypto.randomUUID(),
    product_id: addon.product.id,
    parent_cart_line_id: parentLineId,
    per_unit_qty: perUnitQty,
    price_override: addon.price_override,
    unit_price: effectivePrice,
    original_unit_price: effectivePrice,
    quantity,
    subtotal: roundMoney(effectivePrice * quantity),
  };
}

export function buildConfiguredCartLines(
  product: Product,
  options: AddToCartOptions | undefined,
  buildParent: (p: Product, opts?: AddToCartOptions) => CartItem,
): CartItem[] {
  const addons = options?.addons ?? [];
  const lineId = options?.cartLineId ?? (addons.length > 0 ? crypto.randomUUID() : product.id);
  const parent = buildParent(product, { ...options, cartLineId: lineId });
  if (addons.length === 0) return [parent];
  const children = addons.map((addon) =>
    buildChildAddonCartItem(parent.id, parent.quantity, addon),
  );
  return [parent, ...children];
}

export function findMatchingCartParent(
  cart: CartItem[],
  productId: string,
  addons: ReadonlyArray<SelectedAddonInput>,
): CartItem | undefined {
  const targetSig = computeAddonSignature(
    addons.map((a) => ({
      product_id: a.product.id,
      per_unit_qty: Math.max(1, Math.round(a.per_unit_qty)),
      price_override: a.price_override,
    })),
  );
  return cart.find((item) => {
    if (item.item_type === "service" || item.parent_cart_line_id || item.is_spot_sourced) {
      return false;
    }
    if (getCartLineProductId(item) !== productId) return false;
    return getParentAddonSignature(cart, item.id) === targetSig;
  });
}

export function applySpotSourcingConfig(
  item: CartItem,
  config: SpotSourcingConfig,
): CartItem {
  const nextQty = config.quantity && config.quantity > 0 ? config.quantity : item.quantity;
  const nextPrice =
    config.sellingPrice !== undefined
      ? Math.max(0, config.sellingPrice)
      : item.unit_price;
  return {
    ...item,
    quantity: nextQty,
    unit_price: nextPrice,
    subtotal: roundMoney(nextPrice * nextQty),
    is_spot_sourced: true,
    sourcing_cost: config.sourcingCost ?? item.sourcing_cost ?? item.cost_price ?? 0,
    sourcing_payment_source: config.paymentSource ?? item.sourcing_payment_source ?? "cash_drawer",
    sourcing_partner: config.partner ?? item.sourcing_partner ?? "",
  };
}

export function stripSpotSourcingConfig(
  item: CartItem,
  availableStock: number,
  canSellWithoutStock: boolean,
  isResellerSale: boolean,
): CartItem {
  const { is_spot_sourced: _iss, sourcing_cost: _sc, sourcing_payment_source: _sps, sourcing_partner: _sp, ...rest } = item;
  const nextQty = !canSellWithoutStock ? Math.min(rest.quantity, availableStock) : rest.quantity;
  const nextPrice = isResellerSale ? rest.unit_price : rest.original_unit_price;
  return {
    ...(rest as CartItem),
    quantity: nextQty,
    unit_price: nextPrice,
    subtotal: roundMoney(nextPrice * nextQty),
  };
}

export function updateCartSpotSourcing(
  cart: CartItem[],
  id: string,
  config: SpotSourcingConfig | null,
  availableStock: number,
  canSellWithoutStock: boolean,
  isResellerSale: boolean,
  splitOptions?: SpotSourcingSplitOptions,
): { cart: CartItem[]; removedName?: string } {
  if (!config || !config.isSpotSourced) {
    const target = cart.find((item) => item.id === id);
    const targetPid = target ? getCartLineProductId(target) : id;
    const hasShelfSibling = cart.some(
      (item) =>
        item.id !== id &&
        getCartLineProductId(item) === targetPid &&
        !item.is_spot_sourced &&
        !item.parent_cart_line_id,
    );
    if (target?.is_spot_sourced && (hasShelfSibling || id.endsWith(":spot_sourced"))) {
      return {
        cart: cart.filter((item) => item.id !== id && item.parent_cart_line_id !== id),
        removedName: target.name || "Spot-sourced item",
      };
    }
    if (!canSellWithoutStock && availableStock <= 0) {
      return {
        cart: cart.filter((item) => item.id !== id && item.parent_cart_line_id !== id),
        removedName: target?.name || "Item",
      };
    }
    return {
      cart: cart.map((item) =>
        item.id === id
          ? stripSpotSourcingConfig(item, availableStock, canSellWithoutStock, isResellerSale)
          : item,
      ),
    };
  }

  if (
    splitOptions?.isSplit &&
    (splitOptions.shelfQuantity ?? 0) > 0 &&
    (splitOptions.spotQuantity ?? 0) > 0
  ) {
    const existing = cart.find((item) => item.id === id);
    if (!existing) return { cart };

    const baseProductId = getCartLineProductId(existing);
    const shelfQty = splitOptions.shelfQuantity ?? 0;
    const spotQty = splitOptions.spotQuantity ?? 0;
    const sellingPrice =
      config.sellingPrice !== undefined ? Math.max(0, config.sellingPrice) : existing.unit_price;

    const shelfLine: CartItem = {
      ...existing,
      id: existing.is_spot_sourced ? baseProductId : existing.id,
      product_id: baseProductId,
      quantity: shelfQty,
      subtotal: roundMoney(existing.unit_price * shelfQty),
      is_spot_sourced: undefined, sourcing_cost: undefined,
      sourcing_payment_source: undefined, sourcing_partner: undefined,
    };

    const existingSpotSibling = cart.find(
      (item) =>
        item.id !== existing.id &&
        getCartLineProductId(item) === baseProductId &&
        item.is_spot_sourced &&
        !item.parent_cart_line_id,
    );
    const spotLineId = existingSpotSibling?.id ?? crypto.randomUUID();
    const spotLine: CartItem = {
      ...existing,
      id: spotLineId,
      product_id: baseProductId,
      quantity: spotQty,
      unit_price: sellingPrice,
      subtotal: roundMoney(sellingPrice * spotQty),
      is_spot_sourced: true,
      sourcing_cost: config.sourcingCost ?? existing.sourcing_cost ?? existing.cost_price ?? 0,
      sourcing_payment_source: config.paymentSource ?? existing.sourcing_payment_source ?? "cash_drawer",
      sourcing_partner: config.partner ?? existing.sourcing_partner ?? "",
    };

    const remainingCart = cart
      .filter((item) => item.id !== id && item.id !== spotLineId && item.id !== shelfLine.id)
      .map((item) => {
        if (item.parent_cart_line_id !== id) return item;
        const perUnit = Math.max(1, Math.round(item.per_unit_qty ?? 1));
        const nextQty = perUnit * shelfQty;
        return {
          ...item,
          parent_cart_line_id: shelfLine.id,
          quantity: nextQty,
          subtotal: roundMoney(item.unit_price * nextQty),
        };
      });
    return {
      cart: [...remainingCart, shelfLine, spotLine],
    };
  }

  return {
    cart: cart.map((item) => (item.id === id ? applySpotSourcingConfig(item, config) : item)),
  };
}

export interface DemandValidationResult {
  blocked: boolean;
  unavailableName?: string;
  outOfStock?: boolean;
  insufficientStock?: number;
  backorderWarnings: Array<{ stock: number; projected: number }>;
}

export function validateDemandIncrease(
  currentDemand: Map<string, number>,
  projectedDemand: Map<string, number>,
  productLookup: (id: string) => Product | undefined,
  canSellWithoutStock: boolean,
  primaryProductId?: string,
): DemandValidationResult {
  const backorderWarnings: Array<{ stock: number; projected: number }> = [];

  for (const [pid, projectedQty] of projectedDemand.entries()) {
    const prevQty = currentDemand.get(pid) ?? 0;
    if (projectedQty <= prevQty) continue;

    const prod = productLookup(pid);
    if (!prod) continue;
    if (prod.is_available === false) {
      return { blocked: true, unavailableName: prod.name, backorderWarnings: [] };
    }
    if (prod.track_stock !== false && projectedQty > prod.stock) {
      if (!canSellWithoutStock) {
        if (pid === primaryProductId && prod.stock <= 0 && prevQty === 0) {
          return { blocked: true, outOfStock: true, backorderWarnings: [] };
        }
        return { blocked: true, insufficientStock: prod.stock, backorderWarnings: [] };
      }
      if (prevQty <= prod.stock) {
        backorderWarnings.push({ stock: prod.stock, projected: projectedQty });
      }
    }
  }

  return { blocked: false, backorderWarnings };
}

export function buildQuantityOverrides(
  cart: CartItem[],
  id: string,
  newQuantity: number,
): Map<string, number> {
  const overrides = new Map<string, number>([[id, newQuantity]]);
  for (const child of cart) {
    if (child.parent_cart_line_id === id) {
      const perUnit = Math.max(1, Math.round(child.per_unit_qty ?? 1));
      overrides.set(child.id, perUnit * newQuantity);
    }
  }
  return overrides;
}

export function applyCartQuantityUpdate(
  cart: CartItem[],
  id: string,
  newQuantity: number,
  parentLine?: CartItem,
): CartItem[] {
  const nextPerUnit =
    parentLine && parentLine.quantity > 0
      ? Math.max(1, Math.round(newQuantity / parentLine.quantity))
      : null;
  const resolvedQuantity =
    nextPerUnit !== null && parentLine ? nextPerUnit * parentLine.quantity : Math.max(1, Math.round(newQuantity));

  return cart.map((item) => {
    if (item.id === id) {
      return {
        ...item,
        quantity: resolvedQuantity,
        subtotal: roundMoney(item.unit_price * resolvedQuantity),
        ...(nextPerUnit !== null ? { per_unit_qty: nextPerUnit } : {}),
      };
    }
    if (item.parent_cart_line_id === id) {
      const perUnit = Math.max(1, Math.round(item.per_unit_qty ?? 1));
      const childQty = perUnit * resolvedQuantity;
      return {
        ...item,
        quantity: childQty,
        subtotal: roundMoney(item.unit_price * childQty),
      };
    }
    return item;
  });
}
