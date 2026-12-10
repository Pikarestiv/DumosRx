import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

const toastActions: Array<{ message: string; undo?: () => void }> = [];
const warnings: string[] = [];
const errors: string[] = [];

vi.mock("@/lib/hooks/use-stock-visibility", () => ({
  useStockVisibility: () => ({ canSeeQuantities: true }),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(
    (message: string, opts?: { action?: { onClick?: () => void } }) => {
      toastActions.push({ message, undo: opts?.action?.onClick });
    },
    {
      success: vi.fn(),
      error: (msg: string) => errors.push(msg),
      warning: (msg: string) => warnings.push(msg),
      info: vi.fn(),
    },
  ),
}));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    vatPercentage: 0,
    t: (k: string) => k,
  }),
}));

let mockCanSellWithoutStock = false;
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    canUseLoyaltyProgram: true,
    canSellWithoutStock: mockCanSellWithoutStock,
  }),
}));

import { usePOSCart, clearPOSCartStorage, type Product } from "@/lib/hooks/use-pos-cart";
import { buildCartQuantityMap } from "@/components/pos/pos-product-list";

function menuProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "pizza-1",
    name: "Chicken Pizza",
    generic_name: "",
    strength: "Medium",
    unit_price: 7000,
    cost_price: 3500,
    stock: 0,
    track_stock: false,
    is_available: true,
    ...overrides,
  };
}

describe("POS cart add-on instances, proportional scaling & aggregated stock", () => {
  beforeEach(() => {
    toastActions.length = 0;
    warnings.length = 0;
    errors.length = 0;
    mockCanSellWithoutStock = false;
    clearPOSCartStorage();
  });

  it("keeps two parent instances with different add-on configurations separate and scales children proportionally", () => {
    const pizza = menuProduct();
    const cheese = menuProduct({
      id: "addon-cheese",
      name: "Extra Cheese",
      unit_price: 500,
      cost_price: 200,
      track_stock: false,
      is_addon: true,
    });
    const chicken = menuProduct({
      id: "addon-chicken",
      name: "Grilled Chicken",
      unit_price: 1000,
      cost_price: 500,
      track_stock: false,
      is_addon: true,
    });

    const { result } = renderHook(() => usePOSCart([pizza, cheese, chicken]));

    act(() => {
      result.current.addToCart(pizza, {
        addons: [{ product: cheese, per_unit_qty: 2, price_override: 450 }],
      });
    });
    act(() => {
      result.current.addToCart(pizza, {
        addons: [{ product: chicken, per_unit_qty: 1, price_override: null }],
      });
    });

    const parents = result.current.cart.filter((i) => !i.parent_cart_line_id);
    expect(parents).toHaveLength(2);
    expect(parents[0].id).not.toBe(parents[1].id);
    expect(parents[0].product_id).toBe("pizza-1");
    expect(parents[1].product_id).toBe("pizza-1");

    const firstParentId = parents[0].id;
    const firstChild = result.current.cart.find((i) => i.parent_cart_line_id === firstParentId);
    expect(firstChild?.product_id).toBe("addon-cheese");
    expect(firstChild?.per_unit_qty).toBe(2);
    expect(firstChild?.price_override).toBe(450);
    expect(firstChild?.unit_price).toBe(450);
    expect(firstChild?.quantity).toBe(2);
    expect(firstChild?.subtotal).toBe(900);

    act(() => {
      result.current.updateQuantity(firstParentId, 3);
    });

    const updatedParent = result.current.cart.find((i) => i.id === firstParentId);
    const updatedChild = result.current.cart.find((i) => i.parent_cart_line_id === firstParentId);
    expect(updatedParent?.quantity).toBe(3);
    expect(updatedParent?.subtotal).toBe(21000);
    expect(updatedChild?.quantity).toBe(6);
    expect(updatedChild?.subtotal).toBe(2700);
  });

  it("removes parent and its children together and restores both on Undo", () => {
    const pizza = menuProduct();
    const cheese = menuProduct({
      id: "addon-cheese",
      name: "Extra Cheese",
      unit_price: 500,
      track_stock: false,
      is_addon: true,
    });
    const other = menuProduct({ id: "burger-1", name: "Burger", unit_price: 4000 });

    const { result } = renderHook(() => usePOSCart([pizza, cheese, other]));

    act(() => {
      result.current.addToCart(pizza, {
        addons: [{ product: cheese, per_unit_qty: 1, price_override: null }],
      });
      result.current.addToCart(other);
    });

    const pizzaLineId = result.current.cart.find((i) => i.product_id === "pizza-1")?.id as string;
    expect(result.current.cart).toHaveLength(3);

    act(() => {
      result.current.removeFromCart(pizzaLineId);
    });

    expect(result.current.cart).toHaveLength(1);
    expect(result.current.cart[0].id).toBe("burger-1");

    const undoToast = toastActions.at(-1);
    expect(undoToast?.undo).toBeTypeOf("function");

    act(() => {
      undoToast?.undo?.();
    });

    expect(result.current.cart).toHaveLength(3);
    expect(result.current.cart.some((i) => i.id === pizzaLineId)).toBe(true);
    expect(result.current.cart.some((i) => i.parent_cart_line_id === pizzaLineId)).toBe(true);
  });

  it("validates tracked stock using summed demand across parent instances sharing an add-on", () => {
    const pizza = menuProduct();
    const drink = menuProduct({
      id: "drink-cola",
      name: "Canned Cola",
      unit_price: 800,
      track_stock: true,
      stock: 4,
      is_addon: true,
    });
    const cheese = menuProduct({
      id: "addon-cheese",
      name: "Extra Cheese",
      unit_price: 500,
      track_stock: false,
      is_addon: true,
    });

    const { result } = renderHook(() => usePOSCart([pizza, drink, cheese]));

    act(() => {
      result.current.addToCart(pizza, {
        addons: [{ product: drink, per_unit_qty: 2, price_override: null }],
      });
      result.current.addToCart(pizza, {
        addons: [
          { product: drink, per_unit_qty: 1, price_override: null },
          { product: cheese, per_unit_qty: 1, price_override: null },
        ],
      });
    });

    // Combined demand for drink-cola is 2 + 1 = 3 (stock is 4).
    const parents = result.current.cart.filter((i) => !i.parent_cart_line_id);
    expect(parents).toHaveLength(2);
    const secondParentId = parents[1].id;

    // Scaling first parent to qty 2 demands 2*2 + 1 = 5 > 4 -> blocked!
    act(() => {
      result.current.updateQuantity(parents[0].id, 2);
    });
    expect(warnings.length).toBeGreaterThan(0);
    expect(result.current.cart.find((i) => i.id === parents[0].id)?.quantity).toBe(1);

    // Scaling second parent to qty 2 demands 2 + 2 = 4 <= 4 -> allowed!
    warnings.length = 0;
    act(() => {
      result.current.updateQuantity(secondParentId, 2);
    });
    expect(result.current.cart.find((i) => i.id === secondParentId)?.quantity).toBe(2);
    expect(
      result.current.cart.find((i) => i.parent_cart_line_id === secondParentId && i.product_id === "drink-cola")?.quantity,
    ).toBe(2);

    // Adding a third instance needing 1 more drink (total 5 > 4) -> blocked!
    act(() => {
      result.current.addToCart(pizza, {
        addons: [{ product: drink, per_unit_qty: 1, price_override: 750 }],
      });
    });
    expect(result.current.cart.filter((i) => !i.parent_cart_line_id)).toHaveLength(2);
  });

  it("sums cartQuantityMap by product_id across multiple configured parent and child instances", () => {
    const pizza = menuProduct();
    const cheese = menuProduct({ id: "addon-cheese", name: "Extra Cheese", unit_price: 500, is_addon: true });

    const { result } = renderHook(() => usePOSCart([pizza, cheese]));

    act(() => {
      result.current.addToCart(pizza, {
        quantity: 2,
        addons: [{ product: cheese, per_unit_qty: 1, price_override: null }],
      });
      result.current.addToCart(pizza, { quantity: 1 });
    });

    const qtyMap = buildCartQuantityMap(result.current.cart);
    expect(qtyMap.get("pizza-1")).toBe(3);
    expect(qtyMap.get("addon-cheese")).toBe(2);
  });

  it("steps child add-ons in integer parent multiples, preserves price_override when toggling reseller off, and cascades spot-sourcing split/removal", () => {
    const pizza = menuProduct();
    const cheese = menuProduct({ id: "addon-cheese", name: "Extra Cheese", unit_price: 500, is_addon: true });

    const { result } = renderHook(() => usePOSCart([pizza, cheese]));

    act(() => {
      result.current.addToCart(pizza, {
        quantity: 2,
        addons: [{ product: cheese, per_unit_qty: 2, price_override: 450 }],
      });
    });

    const parent = result.current.cart.find((i) => !i.parent_cart_line_id);
    expect(parent).toBeDefined();
    if (!parent) return;
    const child = result.current.cart.find((i) => i.parent_cart_line_id === parent.id);
    expect(child).toBeDefined();
    if (!child) return;
    expect(child.quantity).toBe(4);
    expect(child.original_unit_price).toBe(450);

    // Snaps non-multiple manual edit to integer multiple of parent quantity (2).
    act(() => {
      result.current.updateQuantity(child.id, 5);
    });
    expect(result.current.cart.find((i) => i.id === child.id)?.quantity).toBe(6);

    // Toggling reseller mode on then off restores price_override (450) rather than catalog 500 or clobbering it.
    act(() => {
      result.current.setIsResellerSale(true);
    });
    act(() => {
      result.current.setIsResellerSale(false);
    });
    const afterReseller = result.current.cart.find((i) => i.id === child.id);
    expect(afterReseller?.unit_price).toBe(450);
    expect(afterReseller?.original_unit_price).toBe(450);

    // Splitting parent across on-hand (1) + spot-sourced (1) rebinds & rescales child cleanly to shelfLine (perUnit 3 * shelfQty 1 = 3).
    act(() => {
      result.current.updateSpotSourcing(
        parent.id,
        { isSpotSourced: true, sourcingCost: 3000, paymentSource: "cash_drawer", partner: "Partner", quantity: 1 },
        { isSplit: true, shelfQuantity: 1, spotQuantity: 1 },
      );
    });
    const parentsAfterSplit = result.current.cart.filter((i) => !i.parent_cart_line_id);
    const childrenAfterSplit = result.current.cart.filter((i) => i.parent_cart_line_id);
    expect(parentsAfterSplit).toHaveLength(2);
    expect(childrenAfterSplit).toHaveLength(1);
    const shelfParent = parentsAfterSplit.find((i) => !i.is_spot_sourced);
    const spotParent = parentsAfterSplit.find((i) => i.is_spot_sourced);
    expect(shelfParent).toBeDefined();
    expect(spotParent).toBeDefined();
    if (!shelfParent || !spotParent) return;
    expect(childrenAfterSplit[0].parent_cart_line_id).toBe(shelfParent.id);
    expect(childrenAfterSplit[0].quantity).toBe(3);

    // Removing the spot-sourced split line leaves shelf parent + its child untouched.
    act(() => {
      result.current.updateSpotSourcing(spotParent.id, null);
    });
    expect(result.current.cart.filter((i) => !i.parent_cart_line_id)).toHaveLength(1);
    expect(result.current.cart.filter((i) => i.parent_cart_line_id === shelfParent.id)).toHaveLength(1);

    // Stripping spot-sourcing on a spot-sourced parent with its own child add-on cascades removal to that child.
    act(() => {
      result.current.addToCart(pizza, {
        quantity: 1,
        forceNewInstance: true,
        isSpotSourced: true,
        sourcingCost: 3000,
        paymentSource: "cash_drawer",
        partner: "Partner",
        addons: [{ product: cheese, per_unit_qty: 1, price_override: 450 }],
      });
    });
    const dedicatedSpot = result.current.cart.find((i) => i.is_spot_sourced && !i.parent_cart_line_id);
    expect(dedicatedSpot).toBeDefined();
    if (!dedicatedSpot) return;
    expect(result.current.cart.filter((i) => i.parent_cart_line_id === dedicatedSpot.id)).toHaveLength(1);
    act(() => {
      result.current.updateSpotSourcing(dedicatedSpot.id, null);
    });
    expect(result.current.cart.filter((i) => i.parent_cart_line_id === dedicatedSpot.id)).toHaveLength(0);
  });
});
