import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const media = vi.hoisted(() => ({ isDesktop: false }));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => media.isDesktop }));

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

import { ResponsiveModal, ResponsiveModalBody } from "@/components/ui/responsive-modal";
import { AddProductDialog } from "@/components/products/add-product-dialog";

const RING_ROOM = ["-mx-1", "px-1", "-my-1", "py-1"];

function classesOf(element: Element | null): string[] {
  return element?.className.split(/\s+/) ?? [];
}

function scrollContainerOf(element: HTMLElement): HTMLElement {
  let node = element.parentElement;
  while (node && !/\boverflow-(y-)?(auto|hidden)\b/.test(node.className)) node = node.parentElement;
  if (!node) throw new Error("no clipping ancestor");
  return node;
}

function renderModal(className?: string) {
  render(
    <ResponsiveModal open onOpenChange={() => {}} title="Add" className={className}>
      <input aria-label="Name" />
    </ResponsiveModal>,
  );
  return scrollContainerOf(screen.getByLabelText("Name"));
}

describe("ResponsiveModalBody", () => {
  it("scrolls and reserves room for the focus ring on every side", () => {
    render(<ResponsiveModalBody><input aria-label="Price" /></ResponsiveModalBody>);

    const body = scrollContainerOf(screen.getByLabelText("Price"));

    expect(classesOf(body)).toEqual(
      expect.arrayContaining(["flex-1", "min-h-0", "overflow-y-auto", "stable-scrollbar", ...RING_ROOM]),
    );
  });

  it("lets a caller's own padding and margin replace the default ring room without dropping the scroll classes", () => {
    render(
      <ResponsiveModalBody className="px-4 mx-0 sm:px-1 sm:-mx-1">
        <input aria-label="Price" />
      </ResponsiveModalBody>,
    );

    const classes = classesOf(scrollContainerOf(screen.getByLabelText("Price")));

    expect(classes).toEqual(
      expect.arrayContaining(["overflow-y-auto", "flex-1", "min-h-0", "px-4", "mx-0", "sm:px-1", "sm:-mx-1", "-my-1", "py-1"]),
    );
    expect(classes).not.toContain("px-1");
    expect(classes).not.toContain("-mx-1");
  });
});

describe("ResponsiveModal focus ring room", () => {
  beforeEach(() => {
    media.isDesktop = false;
  });

  it("gives fields placed straight in the desktop dialog ring room on every side", () => {
    media.isDesktop = true;

    const container = renderModal();

    expect(classesOf(container)).toEqual(expect.arrayContaining(RING_ROOM));
    expect(classesOf(container)).not.toContain("px-0.5");
  });

  it("gives fields placed straight in the mobile drawer ring room on every side", () => {
    const container = renderModal();

    expect(classesOf(container)).toEqual(expect.arrayContaining(RING_ROOM));
  });

  it("keeps the drawer's scroll area inside the screen edge when the caller removes the drawer padding", () => {
    const container = renderModal("px-0");

    expect(classesOf(container)).not.toContain("-mx-1");
    expect(classesOf(container)).toEqual(expect.arrayContaining(["-my-1", "py-1"]));
  });
});

describe("AddProductDialog Selling price field", () => {
  function sellingPriceScrollContainer() {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AddProductDialog open onOpenChange={vi.fn()} onAddProduct={vi.fn()} />
      </QueryClientProvider>,
    );
    return scrollContainerOf(screen.getByLabelText("Selling price"));
  }

  it("sits in a scroll area that reserves ring room on desktop and keeps the full mobile inset", () => {
    const classes = classesOf(sellingPriceScrollContainer());

    expect(classes).toEqual(
      expect.arrayContaining(["overflow-y-auto", "stable-scrollbar", "px-4", "mx-0", "sm:px-1", "sm:-mx-1"]),
    );
    expect(classes).not.toContain("sm:px-0");
  });
});
