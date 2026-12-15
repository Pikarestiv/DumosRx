import { beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProductCombobox } from "@/components/ui/product-combobox";

if (typeof CSS === "undefined" || !CSS.escape) {
  (global as unknown as { CSS: { escape: (s: string) => string } }).CSS = {
    escape: (s: string) => s,
  };
}

const searchNafdacCatalogMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({
    storeProfile: { store_type: "pharmacy", uppercase_display_enabled: 1 },
  }),
}));

vi.mock("@/lib/hooks/use-product-list", () => ({
  useProductList: () => ({
    data: [
      {
        id: "p1",
        name: "Norvasc",
        generic_name: "Amlodipine",
        nafdac_number: "04-7711",
        stock_quantity: 20,
        reorder_level: 5,
      },
    ],
  }),
}));

vi.mock("@/lib/db/queries/nafdac-catalog", () => ({
  hasNafdacCatalogData: vi.fn().mockResolvedValue(true),
  lookupNafdacByNrn: vi.fn().mockResolvedValue([]),
  normalizeNrn: (v?: string | null) => (v ?? "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase(),
  searchNafdacCatalog: searchNafdacCatalogMock,
}));

function renderCombobox(value: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProductCombobox value={value} onChange={vi.fn()} showCreateNewOption={false} />
    </QueryClientProvider>,
  );
}

describe("ProductCombobox suggestions", () => {
  beforeEach(() => {
    cleanup();
    searchNafdacCatalogMock.mockReset().mockResolvedValue([]);
  });

  it("does not offer a global or NAFDAC suggestion for a name already in the store catalog", async () => {
    searchNafdacCatalogMock.mockResolvedValue([
      {
        greenbook_product_id: 500,
        product_name: "Norvasc",
        normalized_name: "norvasc",
        registration_number: "04-7711",
        normalized_nrn: "047711",
        category: "Drugs",
        active_ingredients: "Amlodipine",
        strength: "5 mg",
        dosage_form: "Tablet",
        route: "Oral",
        pack_size: "3 x 10",
        manufacturer_name: "Pfizer",
        applicant_name: "Pfizer",
        marketing_category: "POM",
        atc_code: null,
        status: "Active",
        catalog_version: 1,
      },
    ]);

    renderCombobox("Norvasc");
    fireEvent.focus(screen.getByRole("combobox"));

    await waitFor(() => expect(searchNafdacCatalogMock).toHaveBeenCalled());
    expect(screen.getAllByText(/^norvasc$/i)).toHaveLength(1);
    expect(screen.queryByText("Suggested")).toBeNull();
  });

  it("finds an existing catalog product when searching its NAFDAC number without hyphens", async () => {
    renderCombobox("047711");
    fireEvent.focus(screen.getByRole("combobox"));

    await waitFor(() => expect(searchNafdacCatalogMock).toHaveBeenCalled());
    expect(screen.getByText(/^norvasc$/i)).toBeTruthy();
    expect(screen.queryByText("Suggested")).toBeNull();
  });
});
