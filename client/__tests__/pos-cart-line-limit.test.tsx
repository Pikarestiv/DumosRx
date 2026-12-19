import { describe, it, expect, vi } from "vitest";
import { render, within } from "@testing-library/react";

vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => true }));
vi.mock("@/lib/hooks/use-uppercase-display", () => ({ useUppercaseDisplayClass: () => "" }));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    withRestriction: (fn: unknown) => fn,
    canUseResellerCommission: false,
    canUseMarkupSales: false,
    canUseProformaQuotes: true,
  }),
}));
vi.mock("@/components/pos/pos-redeem-reward", () => ({ POSRedeemReward: () => null }));
vi.mock("@/components/pos/request-item-dialog", () => ({ RequestItemDialog: () => null }));
vi.mock("@/components/pos/proforma-preview-dialog", () => ({ ProformaPreviewDialog: () => null }));

import { POSCart } from "@/components/pos/pos-cart";
import type { CartItem } from "@/lib/hooks/use-pos-cart";

const line = (id: string, name: string) =>
  ({ id, product_id: id, name, unit_price: 100, original_unit_price: 100, quantity: 2, subtotal: 200, stock: 2 }) as unknown as CartItem;

const cart = [line("p1", "Panadol"), line("p2", "Vitamin C")];

function renderCart(lineLimitNote?: (item: CartItem) => string | null) {
  const { container } = render(
    <POSCart
      cart={cart}
      subtotal={400}
      tax={0}
      total={400}
      discount={0}
      vatPercentage={0}
      updateQuantity={vi.fn()}
      removeFromCart={vi.fn()}
      onRequestClearCart={vi.fn()}
      onCheckout={vi.fn()}
      lineLimitNote={lineLimitNote}
    />,
  );
  const row = (id: string) => container.querySelector(`[data-cart-item-id="${id}"]`) as HTMLElement;
  const plus = (id: string) => within(row(id)).getByRole("button", { name: "Increase quantity" }) as HTMLButtonElement;
  return { row, plus };
}

describe("shared POS cart stock limit", () => {
  it("leaves every line's + enabled when no limit is supplied, as on the main POS", () => {
    const { plus } = renderCart();
    expect(plus("p1").disabled).toBe(false);
    expect(plus("p2").disabled).toBe(false);
  });

  it("disables + and shows the note only on lines at their limit", () => {
    const { row, plus } = renderCart((item) => (item.id === "p1" ? "Only 2 in stock" : null));
    expect(plus("p1").disabled).toBe(true);
    expect(row("p1").textContent).toContain("Only 2 in stock");
    expect(plus("p2").disabled).toBe(false);
    expect(row("p2").textContent).not.toContain("in stock");
  });
});
