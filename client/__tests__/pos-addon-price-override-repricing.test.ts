import { describe, it, expect } from "vitest";
import { buildChildAddonCartItem } from "@/lib/hooks/pos-cart-helpers";
import { repriceCartFromCatalog } from "@/lib/hooks/use-pos-cart-store";
import type { POSProduct as Product } from "@/lib/types/product";

const cheese = (overrides: Partial<Product> = {}) =>
  ({
    id: "cheese",
    name: "Extra Cheese",
    unit_price: 500,
    cost_price: 100,
    track_stock: false,
    is_addon: true,
    ...overrides,
  }) as unknown as Product;

describe("price-override add-on lines keep the override as their list price", () => {
  it("built line lists at the override price, not the catalog price", () => {
    const line = buildChildAddonCartItem("parent-1", 2, { product: cheese(), per_unit_qty: 1, price_override: 300 });

    expect(line.unit_price).toBe(300);
    expect(line.original_unit_price).toBe(300);
    expect(line.subtotal).toBe(600);
  });

  it("a repricing pass triggered by a cost change leaves the override as the list price", () => {
    const line = buildChildAddonCartItem("parent-1", 2, { product: cheese(), per_unit_qty: 1, price_override: 300 });

    const { cart } = repriceCartFromCatalog([line], [cheese({ unit_price: 650, cost_price: 180 })]);

    expect(cart[0].cost_price).toBe(180);
    expect(cart[0].unit_price).toBe(300);
    expect(cart[0].original_unit_price).toBe(300);
    expect(cart[0].subtotal).toBe(600);
  });

  it("a zero override stays a free line with a zero list price after repricing", () => {
    const line = buildChildAddonCartItem("parent-1", 1, { product: cheese(), per_unit_qty: 1, price_override: 0 });

    const { cart } = repriceCartFromCatalog([line], [cheese({ cost_price: 120 })]);

    expect(cart[0].unit_price).toBe(0);
    expect(cart[0].original_unit_price).toBe(0);
    expect(cart[0].subtotal).toBe(0);
  });
});
