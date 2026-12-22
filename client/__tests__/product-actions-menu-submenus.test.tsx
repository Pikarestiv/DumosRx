import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => true }));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => ({ canManageStockBatch: true }) }));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { name: "Dumos", online_store_enabled: 1, uppercase_display_enabled: 0 } }),
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({ storefrontEntitlements: null, currentTier: "pro" }),
}));
vi.mock("@/lib/hooks/use-storefront-settings", () => ({ useStorefrontSettings: () => ({ data: undefined }) }));

import { ProductActionsMenu } from "@/components/products/product-actions-menu";

function openMenu() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <ProductActionsMenu onManageCategories={() => {}} onProductsChanged={() => {}} />
    </QueryClientProvider>,
  );
  fireEvent.pointerDown(screen.getByRole("button", { name: /product actions/i }), { button: 0, ctrlKey: false, pointerType: "mouse" });
}

describe("Product actions sub-menus", () => {
  it("opens the export formats from the keyboard", async () => {
    openMenu();
    const trigger = screen.getByRole("menuitem", { name: /export product list/i });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowRight" });
    expect(await screen.findByRole("menuitem", { name: /export as csv/i })).toBeTruthy();
  });

  it("renders the sub-menu outside the parent menu so the parent's scroll box cannot clip it", async () => {
    openMenu();
    const trigger = screen.getByRole("menuitem", { name: /export product list/i });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowRight" });
    const csv = await screen.findByRole("menuitem", { name: /export as csv/i });

    expect(trigger.closest('[data-slot="dropdown-menu-content"]')?.contains(csv)).toBe(false);
  });

  it("opens the online store visibility choices on click", async () => {
    openMenu();
    const trigger = screen.getByRole("menuitem", { name: /^online store visibility$/i });
    fireEvent.pointerMove(trigger, { pointerType: "mouse" });
    fireEvent.click(trigger);
    expect(await screen.findByRole("menuitem", { name: /^list all products on online store$/i })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /^remove all products from online store$/i })).toBeTruthy();
  });

  it("turns a menu item's icon to the highlighted text colour when the row is focused", () => {
    openMenu();
    const item = screen.getByRole("menuitem", { name: /manage categories/i });
    expect(item.className).toContain("focus:[&_svg:not([class*='text-'])]:text-accent-foreground");
  });
});
