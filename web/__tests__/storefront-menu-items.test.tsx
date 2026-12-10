import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { ProductCard } from "@/components/storefront/product-card";
import { OrderingSteps } from "@/components/storefront/ordering-steps";
import { useCartStore } from "@/lib/store/use-cart-store";
import { presentableErrorMessage } from "@/lib/api/base-client";
import { storefrontCopy, storefrontTaglineKey } from "@/lib/storefront-copy";
import { EN_MESSAGES } from "@/lib/storefront-messages-en";
import { FR_MESSAGES } from "@/lib/storefront-messages-fr";
import type { StorefrontProduct } from "@/lib/types/storefront";

vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

const pizza = (overrides: Partial<StorefrontProduct> = {}): StorefrontProduct => ({
  id: "pizza-m",
  name: "chicken pizza",
  strength: "Medium",
  selling_price: 4500,
  in_stock: true,
  is_available: true,
  ...overrides,
});

const addButton = () => screen.getByRole("button", { name: /add/i }) as HTMLButtonElement;

describe("storefront menu items", () => {
  beforeEach(() => useCartStore.setState({ carts: {} }));

  it("an untracked restaurant item with no stock quantity reads Available and can be added", () => {
    render(<ProductCard product={pizza()} storeSlug="s" storeType="restaurant" />);

    expect(screen.getByRole("heading", { name: "Chicken Pizza – Medium" })).toBeTruthy();
    expect(screen.getByText("Available")).toBeTruthy();
    expect(addButton().disabled).toBe(false);
  });

  it("a restaurant item marked unavailable reads Sold out and cannot be added", () => {
    render(<ProductCard product={pizza({ is_available: false, in_stock: false })} storeSlug="s" storeType="restaurant" />);

    expect(screen.getByText("Sold out")).toBeTruthy();
    expect(addButton().disabled).toBe(true);
  });

  it("a hardware item marked unavailable with 10 in stock reads Unavailable and cannot be added", () => {
    const hammer = pizza({ name: "hammer", strength: "", stock_quantity: 10, is_available: false, in_stock: false });
    render(<ProductCard product={hammer} storeSlug="s" storeType="hardware" />);

    expect(screen.getByText("Unavailable")).toBeTruthy();
    expect(screen.queryByText("In stock")).toBeNull();
    expect(addButton().disabled).toBe(true);
  });

  it("a tracked hardware item at zero stock still reads Out of stock", () => {
    render(<ProductCard product={pizza({ name: "nails", strength: null, stock_quantity: 0, in_stock: false })} storeSlug="s" storeType="hardware" />);

    expect(screen.getByText("Out of stock")).toBeTruthy();
  });

  it("a pharmacy card leaves the strength out of the heading", () => {
    render(<ProductCard product={pizza({ name: "paracetamol", strength: "500mg", stock_quantity: 20 })} storeSlug="s" storeType="pharmacy" />);

    expect(screen.getByRole("heading", { name: "Paracetamol" })).toBeTruthy();
  });

  it("puts the size in the cart line name", () => {
    render(<ProductCard product={pizza()} storeSlug="s" storeType="restaurant" />);

    fireEvent.click(addButton());

    expect(useCartStore.getState().carts.s).toEqual([{ id: "pizza-m", name: "chicken pizza – Medium", price: 4500, quantity: 1 }]);
  });

  it("restaurant ordering steps use the restaurant wording", () => {
    render(<OrderingSteps storeType="restaurant" paymentWays={{ delivery: false, transfer: false, online: false }} />);

    expect(screen.getByText(EN_MESSAGES["steps.choose.body.restaurant"])).toBeTruthy();
    expect(screen.getByText(EN_MESSAGES["steps.collect.body.restaurant"])).toBeTruthy();
  });

  it("gives restaurants their own copy and tagline, in English and French", () => {
    const restaurant = { store_type: "restaurant" };

    expect(storefrontTaglineKey(restaurant)).toBe("tagline.restaurant");
    expect(storefrontCopy(restaurant)).not.toEqual(storefrontCopy({ store_type: "general" }));
    expect(FR_MESSAGES["stock.out.restaurant"]).not.toBe(EN_MESSAGES["stock.out.restaurant"]);
  });

  it("shows the checkout refusal for an unavailable item as the server words it", () => {
    expect(presentableErrorMessage(422, { message: "chicken pizza is not available right now." })).toBe(
      "chicken pizza is not available right now.",
    );
  });
});
