import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProductDatabaseFilters } from "@/components/products/product-database-filters";
import { transformProduct, type Product } from "@/components/products/types";
import type { ProductWithDetails } from "@/lib/types/product";

const granted = vi.hoisted(() => ({ keys: new Set<string>() }));
const printer = vi.hoisted(() => ({ jobs: [] as string[] }));
const viewport = vi.hoisted(() => ({ isDesktop: true }));

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => viewport.isDesktop }));

vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: (key: string) => granted.keys.has(key),
}));
vi.mock("@/lib/context/auth-context", () => ({
  useAuth: () => ({ canManageStockBatch: true }),
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { currency: "NGN", uppercase_display_enabled: 0 } }),
}));
vi.mock("@/lib/utils/print-node", () => ({
  printNode: (node: HTMLElement) => {
    printer.jobs.push(node.innerHTML);
    return Promise.resolve();
  },
}));

const product = (fields: Partial<ProductWithDetails>): Product =>
  transformProduct({ id: "p1", name: "Paracetamol", selling_price: 1250, cost_price: 900, ...fields } as ProductWithDetails);

function renderFilters(labelProducts?: Product[]) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
    <ProductDatabaseFilters
      searchTerm=""
      setSearchTerm={() => {}}
      categoryFilter="all"
      setCategoryFilter={() => {}}
      statusFilter="all"
      setStatusFilter={() => {}}
      categories={["all"]}
      statuses={["all"]}
      statusCounts={{ owed: 0, duplicates: 0, missingExpiry: 0, expired: 0, expiring: 0, soldOutOfStock: 0, soldLowStock: 0, overStock: 0 }}
      onManageCategories={() => {}}
      onProductsChanged={() => {}}
      labelProducts={labelProducts}
    />
    </QueryClientProvider>,
  );
}

function openActionsMenu() {
  fireEvent.pointerDown(screen.getByRole("button", { name: /product actions/i }), {
    button: 0,
    ctrlKey: false,
    pointerType: "mouse",
  });
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    { measureText: () => ({ width: 5 }) } as unknown as CanvasRenderingContext2D,
  );
  granted.keys = new Set();
  printer.jobs = [];
  viewport.isDesktop = true;
  localStorage.clear();
});

describe("ProductDatabaseFilters label printing", () => {
  it("hides Print labels from a user without print_product_labels", () => {
    renderFilters([product({ barcode: "5901234123457" })]);
    openActionsMenu();
    expect(screen.queryByRole("menuitem", { name: /print barcode labels/i })).toBeNull();
  });

  it("hides Print labels when no product list is passed in", () => {
    granted.keys = new Set(["print_product_labels"]);
    renderFilters(undefined);
    openActionsMenu();
    expect(screen.queryByRole("menuitem", { name: /print barcode labels/i })).toBeNull();
  });

  it("prints each filtered product's selling price on its label", () => {
    granted.keys = new Set(["print_product_labels"]);
    renderFilters([
      product({ barcode: "5901234123457" }),
      product({ id: "p2", name: "Vitamin C", selling_price: 2250, cost_price: 1000 }),
    ]);

    openActionsMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /print barcode labels/i }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /print 2 labels/i }));

    const host = document.createElement("div");
    host.innerHTML = printer.jobs[0];
    const prices = Array.from(host.querySelectorAll(".label .price")).map((p) => p.textContent);
    expect(prices).toEqual([`NGN ${(1250).toLocaleString()}`, `NGN ${(2250).toLocaleString()}`]);
  });

  it("prints labels from the mobile bottom sheet", async () => {
    viewport.isDesktop = false;
    granted.keys = new Set(["print_product_labels"]);
    renderFilters([product({ barcode: "5901234123457" })]);

    fireEvent.click(screen.getByRole("button", { name: /product actions/i }));
    fireEvent.click(await screen.findByRole("button", { name: /print barcode labels/i }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /print 1 label/i }));

    const host = document.createElement("div");
    host.innerHTML = printer.jobs[0];
    expect(Array.from(host.querySelectorAll(".label .price")).map((p) => p.textContent)).toEqual([
      `NGN ${(1250).toLocaleString()}`,
    ]);
  });
});
