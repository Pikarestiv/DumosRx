import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

const { getMock, toastErrorMock, toastInfoMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  toastErrorMock: vi.fn(),
  toastInfoMock: vi.fn(),
}));

vi.mock("@/lib/api/base-client", () => ({
  apiClient: { get: getMock },
}));

vi.mock("sonner", () => ({
  toast: {
    error: toastErrorMock,
    info: toastInfoMock,
    success: vi.fn(),
  },
}));

vi.mock("@/components/storefront/storefront-i18n-provider", () => ({
  useStorefrontI18n: () => ({
    t: (key: string, vars?: Record<string, string>) =>
      `${key}${vars?.names ? `:${vars.names}` : ""}`,
  }),
}));

import { useCart, useCartStore, migrateCartState } from "@/lib/store/use-cart-store";
import { useCartRepricing } from "@/lib/store/use-cart-repricing";

describe("web cart store v3 & add-on repricing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCartStore.setState({ carts: {} });
  });

  it("migrates v2 carts cleanly to v3 and drops pre-v2 unscoped carts", () => {
    expect(migrateCartState({ carts: { shop: [{ id: "p1", name: "Burger", price: 4000, quantity: 2 }] } }, 2)).toEqual({
      carts: {
        shop: [{ id: "p1", lineId: "p1", productId: "p1", name: "Burger", price: 4000, quantity: 2 }],
      },
    });
    expect(migrateCartState({ items: [{ id: "p1" }] }, 1)).toEqual({ carts: {} });
  });

  it("keeps distinct add-on configurations separate, merges identical ones, and computes addon-inclusive totals", () => {
    const { result } = renderHook(() => useCart("bistro"));

    act(() => {
      result.current.addItem({
        id: "pizza-1",
        productId: "pizza-1",
        name: "Chicken Pizza",
        price: 7000,
        quantity: 1,
        addons: [{ productId: "cheese", name: "Extra Cheese", price: 450, perUnitQuantity: 2 }],
      });
      result.current.addItem({
        id: "pizza-1",
        productId: "pizza-1",
        name: "Chicken Pizza",
        price: 7000,
        quantity: 1,
        addons: [{ productId: "bacon", name: "Bacon", price: 800, perUnitQuantity: 1 }],
      });
      result.current.addItem({
        id: "pizza-1",
        productId: "pizza-1",
        name: "Chicken Pizza",
        price: 7000,
        quantity: 1,
        addons: [{ productId: "cheese", name: "Extra Cheese", price: 450, perUnitQuantity: 2 }],
      });
    });

    expect(result.current.items).toHaveLength(2);
    expect(result.current.items[0].quantity).toBe(2);
    expect(result.current.items[1].quantity).toBe(1);
    expect(result.current.items[0].lineId).not.toBe(result.current.items[1].lineId);
    // 2 * (7000 + 2*450) + 1 * (7000 + 800) = 15800 + 7800 = 23600
    expect(result.current.getTotal()).toBe(23600);
    expect(result.current.getItemCount()).toBe(3);
  });

  it("queries /products by deduplicated root productId, updates parent and addon effective_price, and drops unlinked addons", async () => {
    useCartStore.setState({
      carts: {
        bistro: [
          {
            id: "line-1",
            lineId: "line-1",
            productId: "pizza-1",
            name: "Chicken Pizza",
            price: 7000,
            quantity: 2,
            addons: [
              { productId: "cheese", name: "Extra Cheese", price: 500, perUnitQuantity: 2 },
              { productId: "unlinked-dip", name: "Old Dip", price: 300, perUnitQuantity: 1 },
            ],
          },
          {
            id: "line-2",
            lineId: "line-2",
            productId: "pizza-1",
            name: "Chicken Pizza",
            price: 7000,
            quantity: 1,
            addons: [{ productId: "cheese", name: "Extra Cheese", price: 500, perUnitQuantity: 1 }],
          },
        ],
      },
    });

    getMock.mockResolvedValue({
      data: {
        data: [
          {
            id: "pizza-1",
            selling_price: 7500,
            addons: [
              {
                id: "cheese",
                name: "Extra Cheese",
                selling_price: 600,
                effective_price: 450,
                is_available: true,
                in_stock: true,
              },
            ],
          },
        ],
        store: { currency: "NGN", online_payment_available: true },
      },
    });

    const { result } = renderHook(() => useCartRepricing("bistro"));
    await waitFor(() => expect(result.current.pricesLoading).toBe(false));

    expect(getMock).toHaveBeenCalledWith("/storefront/bistro/products", {
      params: { ids: "pizza-1", per_page: 100 },
    });

    const updated = useCartStore.getState().carts.bistro;
    expect(updated).toHaveLength(2);
    expect(updated[0].price).toBe(7500);
    expect(updated[0].lineId).toBe("pizza-1::cheese:2");
    expect(updated[0].addons).toEqual([
      { productId: "cheese", name: "Extra Cheese", price: 450, perUnitQuantity: 2 },
    ]);
    expect(updated[1].addons).toEqual([
      { productId: "cheese", name: "Extra Cheese", price: 450, perUnitQuantity: 1 },
    ]);
    expect(toastInfoMock).toHaveBeenCalledWith("cart.repriced:Chicken Pizza, Chicken Pizza");

    // Dropping an add-on even when parent & remaining add-on prices didn't change still sets lineMoved and rebuilds lineId.
    toastInfoMock.mockClear();
    useCartStore.setState({
      carts: {
        bistro: [
          {
            id: "stale-key",
            lineId: "stale-key",
            productId: "pizza-1",
            name: "Chicken Pizza",
            price: 7500,
            quantity: 1,
            addons: [{ productId: "unlinked-dip", name: "Old Dip", price: 300, perUnitQuantity: 1 }],
          },
        ],
      },
    });
    const r2 = renderHook(() => useCartRepricing("bistro"));
    await waitFor(() => expect(r2.result.current.pricesLoading).toBe(false));
    expect(useCartStore.getState().carts.bistro[0].lineId).toBe("pizza-1");
    expect(toastInfoMock).toHaveBeenCalledWith("cart.repriced:Chicken Pizza");
  });
});
