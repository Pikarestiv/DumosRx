import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  buildCartLineKey,
  cartLineUnitTotal,
  getCartLineId,
  getCartProductId,
} from "@/lib/storefront-cart-lines";

export { buildCartLineKey, cartAddonSignature, cartLineUnitTotal, getCartLineId, getCartProductId } from "@/lib/storefront-cart-lines";

export interface CartAddonItem {
  productId: string;
  name: string;
  price: number;
  perUnitQuantity: number;
}

export interface CartItem {
  id: string;
  lineId?: string;
  productId?: string;
  name: string;
  price: number;
  quantity: number;
  kind?: "service";
  addons?: CartAddonItem[];
}

export function migrateCartState(persistedState: unknown, version: number): { carts: Record<string, CartItem[]> } {
  if (version < 2 || !persistedState || typeof persistedState !== "object") {
    return { carts: {} };
  }
  const rawCarts = (persistedState as { carts?: Record<string, unknown> }).carts;
  if (!rawCarts || typeof rawCarts !== "object") {
    return { carts: {} };
  }
  const migrated: Record<string, CartItem[]> = {};
  for (const [slug, rawItems] of Object.entries(rawCarts)) {
    if (!Array.isArray(rawItems)) continue;
    migrated[slug] = rawItems
      .filter((entry): entry is CartItem => Boolean(entry && typeof entry === "object" && "id" in entry))
      .map((entry) => ({
        ...entry,
        lineId: entry.lineId || entry.id,
        productId: entry.productId || entry.id,
      }));
  }
  return { carts: migrated };
}

interface CartStore {
  carts: Record<string, CartItem[]>;
  addItem: (storeSlug: string, item: CartItem) => void;
  removeItem: (storeSlug: string, id: string) => void;
  updateQuantity: (storeSlug: string, id: string, quantity: number) => void;
  clearCart: (storeSlug: string) => void;
  /** Carry a cart to another scope when that scope is still empty (a brand cart becoming its main branch's cart). */
  moveCart: (from: string, to: string) => void;
  reconcilePrices: (storeSlug: string, prices: Record<string, number>) => void;
  reconcileLines: (storeSlug: string, lines: CartItem[]) => void;
}

// Stable identity so `useCart` on an untouched store doesn't hand back a new
// array (and re-render) on every store update.
const EMPTY_ITEMS: CartItem[] = [];

export const useCartStore = create<CartStore>()(
  persist(
    (set) => ({
      carts: {},
      addItem: (storeSlug, item) =>
        set((state) => {
          const items = state.carts[storeSlug] ?? [];
          const hasAddons = Boolean(item.addons && item.addons.length > 0);
          const productId = getCartProductId(item);
          const targetLineId = item.lineId ?? buildCartLineKey(productId, item.addons);
          const normalizedItem: CartItem = hasAddons
            ? { ...item, id: targetLineId, lineId: targetLineId, productId }
            : item;

          const existingItem = items.find((i) => getCartLineId(i) === targetLineId);
          const nextItems = existingItem
            ? items.map((i) =>
                getCartLineId(i) === targetLineId
                  ? { ...i, quantity: i.quantity + item.quantity }
                  : i,
              )
            : [...items, normalizedItem];
          return { carts: { ...state.carts, [storeSlug]: nextItems } };
        }),
      removeItem: (storeSlug, id) =>
        set((state) => ({
          carts: {
            ...state.carts,
            [storeSlug]: (state.carts[storeSlug] ?? []).filter((i) => getCartLineId(i) !== id),
          },
        })),
      updateQuantity: (storeSlug, id, quantity) =>
        set((state) => ({
          carts: {
            ...state.carts,
            [storeSlug]: (state.carts[storeSlug] ?? []).map((i) =>
              getCartLineId(i) === id ? { ...i, quantity } : i,
            ),
          },
        })),
      clearCart: (storeSlug) =>
        set((state) => ({
          carts: { ...state.carts, [storeSlug]: [] },
        })),
      moveCart: (from, to) =>
        set((state) => {
          const items = state.carts[from] ?? [];
          if (items.length === 0 || (state.carts[to] ?? []).length > 0) return state;
          return { carts: { ...state.carts, [from]: [], [to]: items } };
        }),
      reconcilePrices: (storeSlug, prices) =>
        set((state) => ({
          carts: {
            ...state.carts,
            [storeSlug]: (state.carts[storeSlug] ?? [])
              .filter((i) => prices[getCartLineId(i)] !== undefined)
              .map((i) => {
                const key = getCartLineId(i);
                return i.price === prices[key] ? i : { ...i, price: prices[key] };
              }),
          },
        })),
      reconcileLines: (storeSlug, lines) =>
        set((state) => ({
          carts: {
            ...state.carts,
            [storeSlug]: lines,
          },
        })),
    }),
    {
      name: "dumosrx-cart",
      version: 3,
      migrate: (persistedState, version) => migrateCartState(persistedState, version) as CartStore,
    },
  ),
);

export interface ScopedCart {
  items: CartItem[];
  addItem: (item: CartItem) => void;
  removeItem: (id: string) => void;
  updateQuantity: (id: string, quantity: number) => void;
  clearCart: () => void;
  reconcilePrices: (prices: Record<string, number>) => void;
  getTotal: () => number;
  getItemCount: () => number;
}

/** Scoped view of the cart for a single storefront. */
export function useCart(storeSlug: string): ScopedCart {
  const store = useCartStore();
  const items = store.carts[storeSlug] ?? EMPTY_ITEMS;

  return {
    items,
    addItem: (item) => store.addItem(storeSlug, item),
    removeItem: (id) => store.removeItem(storeSlug, id),
    updateQuantity: (id, quantity) => store.updateQuantity(storeSlug, id, quantity),
    clearCart: () => store.clearCart(storeSlug),
    reconcilePrices: (prices) => store.reconcilePrices(storeSlug, prices),
    getTotal: () => items.reduce((total, item) => total + cartLineUnitTotal(item) * item.quantity, 0),
    getItemCount: () => items.reduce((count, item) => count + item.quantity, 0),
  };
}
