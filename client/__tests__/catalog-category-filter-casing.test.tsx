import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const store = vi.hoisted(() => ({ uppercase: 1 }));

vi.mock("@/lib/hooks/use-permissions", () => ({ useHasPermission: () => false }));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => ({ canManageStockBatch: false }) }));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { name: "Dumos", uppercase_display_enabled: store.uppercase } }),
}));

import { ProductDatabaseFilters } from "@/components/products/product-database-filters";
import { UNCATEGORIZED_CATEGORY_VALUE } from "@/lib/constants/categories";

function renderFilters(categoryFilter: string, setCategoryFilter = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <ProductDatabaseFilters
        searchTerm=""
        setSearchTerm={() => {}}
        categoryFilter={categoryFilter}
        setCategoryFilter={setCategoryFilter}
        statusFilter="all"
        setStatusFilter={() => {}}
        categories={["all", "body mists", "fragrance oils", UNCATEGORIZED_CATEGORY_VALUE]}
        statuses={["all"]}
        statusCounts={{ owed: 0, duplicates: 0, missingExpiry: 0, expired: 0, expiring: 0, soldOutOfStock: 0, soldLowStock: 0, overStock: 0 }}
        onManageCategories={() => {}}
        onProductsChanged={() => {}}
      />
    </QueryClientProvider>,
  );
  return setCategoryFilter;
}

function openCategoryPill() {
  fireEvent.pointerDown(screen.getByRole("button", { name: /^category:/i }), { button: 0, ctrlKey: false, pointerType: "mouse" });
}

beforeEach(() => {
  store.uppercase = 1;
});

describe("Catalog category filter honours the store's capitalisation setting", () => {
  it("shows options and the selected value in capitals when uppercase display is on", () => {
    const setCategoryFilter = renderFilters("body mists");

    expect(screen.getByRole("button", { name: /^category:/i }).textContent).toContain("BODY MISTS");
    openCategoryPill();
    expect(screen.getAllByRole("menuitemradio").map((o) => o.textContent)).toEqual([
      "All",
      "BODY MISTS",
      "FRAGRANCE OILS",
      "UNCATEGORIZED",
    ]);

    fireEvent.click(screen.getByRole("menuitemradio", { name: "FRAGRANCE OILS" }));
    expect(setCategoryFilter).toHaveBeenCalledWith("fragrance oils");
  });

  it("shows options and the selected value in title case when uppercase display is off", () => {
    store.uppercase = 0;
    const setCategoryFilter = renderFilters(UNCATEGORIZED_CATEGORY_VALUE);

    expect(screen.getByRole("button", { name: /^category:/i }).textContent).toContain("Uncategorized");
    openCategoryPill();
    expect(screen.getAllByRole("menuitemradio").map((o) => o.textContent)).toEqual([
      "All",
      "Body Mists",
      "Fragrance Oils",
      "Uncategorized",
    ]);

    fireEvent.click(screen.getByRole("menuitemradio", { name: "Body Mists" }));
    expect(setCategoryFilter).toHaveBeenCalledWith("body mists");
  });
});
