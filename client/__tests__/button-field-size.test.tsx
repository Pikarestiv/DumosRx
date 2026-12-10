import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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

vi.mock("@/lib/db/queries/products", () => ({
  getProductList: () => Promise.resolve([]),
  getSupplierNames: () => Promise.resolve([]),
}));
vi.mock("@/lib/db/queries/categories", () => ({ getCategoryList: () => Promise.resolve([]) }));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeType: "retail",
    t: (key: string) => (key === "product" ? "Product" : key),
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

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AddProductDialog } from "@/components/products/add-product-dialog";

function heightClasses(className: string) {
  return className.split(/\s+/).filter((c) => /^(pointer-coarse:)?(h|size)-/.test(c));
}

describe("Button field sizes", () => {
  const inputHeights = () => {
    render(<Input aria-label="Name" />);
    return heightClasses(screen.getByLabelText("Name").className);
  };

  it("matches the input's height on fine and coarse pointers for a labelled button", () => {
    const expected = inputHeights();

    expect(heightClasses(buttonVariants({ size: "field" }))).toEqual(expected);
  });

  it("is square at the input's height for an icon button", () => {
    const [inputHeight] = inputHeights();

    expect(heightClasses(buttonVariants({ size: "field-icon" }))).toEqual([inputHeight.replace("h-", "size-")]);
  });

  it("still lets a caller add layout classes", () => {
    render(<Button size="field" className="shrink-0">Scan</Button>);

    expect(screen.getByRole("button", { name: "Scan" }).className).toContain("shrink-0");
  });
});

describe("New product form buttons beside fields", () => {
  it("keeps Scan barcode at the Name field's height on every pointer", () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AddProductDialog open onOpenChange={vi.fn()} onAddProduct={vi.fn()} />
      </QueryClientProvider>,
    );

    const nameHeights = heightClasses(screen.getByRole("combobox", { name: /^Name/ }).className);
    const scanHeights = heightClasses(screen.getByRole("button", { name: "Scan barcode" }).className);

    expect(scanHeights).toEqual(nameHeights);
  });
});
