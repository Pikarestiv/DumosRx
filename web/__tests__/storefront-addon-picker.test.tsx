import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const { postMock, getMock, pushMock } = vi.hoisted(() => ({
  postMock: vi.fn(),
  getMock: vi.fn(),
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: pushMock }), useSearchParams: () => new URLSearchParams() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/api/base-client", () => ({
  apiClient: { get: getMock, post: postMock },
}));

import { CheckoutForm } from "@/components/storefront/checkout-form";
import { ProductCard } from "@/components/storefront/product-card";
import { StorefrontCart } from "@/components/storefront/storefront-cart";
import { checkoutLine } from "@/lib/storefront-cart-lines";
import { useCartStore } from "@/lib/store/use-cart-store";
import type { StorefrontProduct } from "@/lib/types/storefront";

const pizzaWithAddons = (overrides: Partial<StorefrontProduct> = {}): StorefrontProduct => ({
  id: "pizza-1",
  name: "chicken pizza",
  strength: "Medium",
  selling_price: 4500,
  in_stock: true,
  is_available: true,
  addons: [
    {
      id: "addon-cheese",
      name: "extra cheese",
      selling_price: 500,
      effective_price: 450,
      is_available: true,
      in_stock: true,
      track_stock: true,
    },
    {
      id: "addon-bacon",
      name: "smoked bacon",
      selling_price: 800,
      effective_price: 800,
      is_available: false,
      in_stock: false,
      track_stock: true,
    },
  ],
  ...overrides,
});

describe("storefront add-on picker, cart & checkout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCartStore.setState({ carts: {} });
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("opens the add-on picker for items with addons, respects unavailability, and adds configured per_unit_quantity", () => {
    render(<ProductCard product={pizzaWithAddons()} storeSlug="bistro" storeType="restaurant" currency="XAF" />);

    fireEvent.click(screen.getByRole("button", { name: /add/i }));
    const dialog = screen.getByRole("dialog");

    expect(within(dialog).getByText("Extra Cheese")).toBeTruthy();
    expect(within(dialog).getByText("Smoked Bacon")).toBeTruthy();

    const increaseCheese = within(dialog).getByRole("button", { name: /increase extra cheese/i });
    const increaseBacon = within(dialog).getByRole("button", { name: /increase smoked bacon/i }) as HTMLButtonElement;
    expect(increaseBacon.disabled).toBe(true);

    fireEvent.click(increaseCheese);
    fireEvent.click(increaseCheese);
    fireEvent.click(within(dialog).getByRole("button", { name: /increase quantity/i }));

    expect(within(dialog).getByText(/10,800/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: /add to cart/i }));

    const lines = useCartStore.getState().carts.bistro;
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      productId: "pizza-1",
      price: 4500,
      quantity: 2,
      addons: [{ productId: "addon-cheese", name: "extra cheese", price: 450, perUnitQuantity: 2 }],
    });
    expect(checkoutLine(lines[0])).toEqual({
      product_id: "pizza-1",
      quantity: 2,
      addons: [{ product_id: "addon-cheese", per_unit_quantity: 2 }],
    });
  });

  it("renders nested add-ons and addon-inclusive totals in StorefrontCart and updates lines by lineId", () => {
    useCartStore.getState().addItem("bistro", {
      id: "pizza-1",
      productId: "pizza-1",
      name: "chicken pizza – Medium",
      price: 4500,
      quantity: 2,
      addons: [{ productId: "addon-cheese", name: "extra cheese", price: 450, perUnitQuantity: 2 }],
    });
    useCartStore.getState().addItem("bistro", {
      id: "pizza-1",
      productId: "pizza-1",
      name: "chicken pizza – Medium",
      price: 4500,
      quantity: 1,
    });

    render(<StorefrontCart storeSlug="bistro" currency="XAF" />);
    fireEvent.click(screen.getByRole("button", { name: /^cart/i }));
    const dialog = screen.getByRole("dialog");

    expect(within(dialog).getByText(/\+ 4 × Extra Cheese/)).toBeTruthy();
    expect(within(dialog).getByText(/15,300/)).toBeTruthy();

    const increaseButtons = within(dialog).getAllByRole("button", { name: /increase quantity of Chicken Pizza/i });
    expect(increaseButtons).toHaveLength(2);
    fireEvent.click(increaseButtons[0]);

    const updated = useCartStore.getState().carts.bistro;
    expect(updated[0].quantity).toBe(3);
    expect(updated[1].quantity).toBe(1);
  });

  it("displays add-ons under the parent in CheckoutForm summary and submits root product_id with per_unit_quantity", async () => {
    useCartStore.getState().addItem("bistro", {
      id: "pizza-1",
      productId: "pizza-1",
      name: "chicken pizza – Medium",
      price: 4500,
      quantity: 2,
      addons: [{ productId: "addon-cheese", name: "extra cheese", price: 450, perUnitQuantity: 2 }],
    });

    getMock.mockResolvedValue({
      data: {
        data: [pizzaWithAddons()],
        store: { currency: "XAF", online_payment_available: false },
      },
    });
    postMock.mockResolvedValue({ data: { order: { id: "order-99" } } });

    render(<CheckoutForm storeSlug="bistro" />);

    expect(await screen.findByText(/10,800/)).toBeTruthy();
    expect(screen.getByText(/\+ 4 × Extra Cheese/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: "Jean Paul" } });
    fireEvent.change(screen.getByLabelText(/phone number/i), { target: { value: "677112233" } });
    fireEvent.click(screen.getByRole("button", { name: /place order/i }));

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith(
        "/storefront/bistro/checkout",
        expect.objectContaining({
          items: [
            {
              product_id: "pizza-1",
              quantity: 2,
              addons: [{ product_id: "addon-cheese", per_unit_quantity: 2 }],
            },
          ],
        }),
      ),
    );
  });
});
