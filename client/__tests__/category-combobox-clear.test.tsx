import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}
if (typeof CSS === "undefined" || !CSS.escape) {
  (globalThis as unknown as { CSS: { escape: (s: string) => string } }).CSS = { escape: (s: string) => s };
}

vi.mock("@/lib/db/queries/categories", () => ({
  getCategoryList: () => Promise.resolve([
    { id: "1", name: "Cement", productCount: 3 },
    { id: "2", name: "Roofing Sheets", productCount: 1 },
  ]),
}));
vi.mock("@/lib/db/queries/products", () => ({
  getProductList: () => Promise.resolve([]),
  getSupplierNames: () => Promise.resolve([]),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeType: "retail",
    t: (key: string) => (key === "product" ? "Product" : key === "category" ? "Category" : key),
    storeProfile: { currency: "NGN", uppercase_display_enabled: 0, store_type: "retail" },
  }),
}));
vi.mock("@/lib/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    canUseEcommerce: true,
    getUpgradeMessage: () => "",
    withRestriction: (fn: unknown) => fn,
  }),
}));
vi.mock("@/components/pos/camera-scanner-dialog", () => ({ CameraScannerDialog: () => null }));

import { CategoryCombobox } from "@/components/ui/category-combobox";
import { AddProductDialog } from "@/components/products/add-product-dialog";

function withQueryClient(node: React.ReactNode) {
  return (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      {node}
    </QueryClientProvider>
  );
}

function StatefulCombobox({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return <CategoryCombobox value={value} onValueChange={setValue} />;
}

function renderCombobox(initial: string) {
  render(withQueryClient(<StatefulCombobox initial={initial} />));
  return screen.getByRole("combobox") as HTMLInputElement;
}

describe("CategoryCombobox clear button", () => {
  it("is not offered while the field is empty", () => {
    renderCombobox("");

    expect(screen.queryByRole("button", { name: "Clear category" })).toBeNull();
  });

  it("is offered once the field has a value and keeps long names clear of it", () => {
    const input = renderCombobox("Cement");

    expect(screen.getByRole("button", { name: "Clear category" })).toBeTruthy();
    expect(input.className).toContain("pr-8");
  });

  it("empties the field, hides itself and leaves focus in the input with the list closed", () => {
    const input = renderCombobox("Roofing Sheets");

    fireEvent.click(screen.getByRole("button", { name: "Clear category" }));

    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "Clear category" })).toBeNull();
  });

  it("still opens, navigates and closes from the keyboard after a clear", async () => {
    const input = renderCombobox("Cement");
    fireEvent.click(screen.getByRole("button", { name: "Clear category" }));

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(await screen.findByRole("option", { name: "Cement" })).toBeTruthy();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("Cement");

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.getAttribute("aria-expanded")).toBe("false");
  });

  it("is not offered on a disabled field", () => {
    render(withQueryClient(<CategoryCombobox value="Cement" onValueChange={() => {}} disabled />));

    expect(screen.queryByRole("button", { name: "Clear category" })).toBeNull();
  });
});

describe("New product form category clear", () => {
  it("clears a picked category so the quick picks are reachable again", () => {
    render(withQueryClient(<AddProductDialog open onOpenChange={vi.fn()} onAddProduct={vi.fn()} />));
    const category = screen.getByLabelText("Category") as HTMLInputElement;
    fireEvent.change(category, { target: { value: "Cement" } });

    fireEvent.click(screen.getByRole("button", { name: "Clear category" }));

    expect(category.value).toBe("");
    expect(document.activeElement).toBe(category);
  });
});
