import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => true }));
vi.mock("@/lib/hooks/use-uppercase-display", () => ({ useUppercaseDisplayClass: () => "" }));

import { POSCartItem } from "@/components/pos/pos-cart-item";
import type { CartItem } from "@/lib/hooks/use-pos-cart";

const item = {
  id: "p1", product_id: "p1", name: "Panadol", quantity: 1, unit_price: 100,
  original_unit_price: 100, subtotal: 100, stock: 10,
} as unknown as CartItem;

function rowSurface(props: Partial<Parameters<typeof POSCartItem>[0]> = {}) {
  const { container } = render(
    <POSCartItem item={item} isLast updateQuantity={vi.fn()} removeFromCart={vi.fn()} {...props} />,
  );
  const row = container.querySelector("[data-cart-item-id]") as HTMLElement;
  return { row, surface: row.querySelector(".touch-pan-y") as HTMLElement };
}

const classes = (el: HTMLElement) => el.className.split(/\s+/);

describe("POS cart line surface (A-469)", () => {
  it("keeps the opaque page surface on a normal line so the swipe backdrop stays hidden", () => {
    const { surface } = rowSurface();
    expect(classes(surface)).toContain("bg-background");
  });

  it("lets the highlight tint show through on the line a scan or tap just changed", () => {
    const { row, surface } = rowSurface({ highlighted: true });
    expect(classes(row)).toContain("bg-primary/10");
    expect(classes(surface)).not.toContain("bg-background");
    expect(classes(surface)).toContain("bg-transparent");
  });

  it("takes the card surface it sits on, so it shows no grey band on a white card", () => {
    const { surface } = rowSurface({ surfaceClassName: "bg-white dark:bg-slate-900" });
    expect(classes(surface)).toContain("bg-white");
    expect(classes(surface)).not.toContain("bg-background");
  });
});
