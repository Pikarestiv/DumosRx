import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";

const state = vi.hoisted(() => ({ canManage: true, isDesktop: true }));

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => state.isDesktop }));
vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => false }));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => ({ canManageStockBatch: state.canManage }) }));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeProfile: { name: "Dumos", uppercase_display_enabled: 0 } }) }));

import { ProductActionsMenu } from "@/components/products/product-actions-menu";

function renderMenu(onManageCategories = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProductActionsMenu onManageCategories={onManageCategories} onProductsChanged={() => {}} />
    </QueryClientProvider>,
  );
  return onManageCategories;
}

beforeEach(() => {
  state.canManage = true;
  state.isDesktop = true;
});

describe("Product actions menu on its own (the mobile catalog toolbar)", () => {
  it("opens category management for someone who can manage stock", () => {
    const onManageCategories = renderMenu();
    fireEvent.pointerDown(screen.getByRole("button", { name: /product actions/i }), { button: 0, ctrlKey: false, pointerType: "mouse" });

    fireEvent.click(screen.getByRole("menuitem", { name: /manage categories/i }));

    expect(onManageCategories).toHaveBeenCalledTimes(1);
  });

  it("opens a bottom sheet on mobile and triggers Manage categories", async () => {
    state.isDesktop = false;
    const onManageCategories = renderMenu();
    fireEvent.click(screen.getByRole("button", { name: /product actions/i }));

    expect(await screen.findByRole("heading", { name: /product actions/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /manage categories/i }));
    expect(onManageCategories).toHaveBeenCalledTimes(1);
  });

  it("renders the desktop dropdown trigger in pre-hydration markup so wide screens never flash the mobile button", () => {
    state.isDesktop = false;
    const html = renderToString(
      <QueryClientProvider client={new QueryClient()}>
        <ProductActionsMenu onManageCategories={() => {}} onProductsChanged={() => {}} />
      </QueryClientProvider>,
    );

    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain("Product actions</span>");
  });

  it("is absent for someone with nothing to do in it", () => {
    state.canManage = false;
    renderMenu();

    expect(screen.queryByRole("button", { name: /product actions/i })).toBeNull();
  });
});
