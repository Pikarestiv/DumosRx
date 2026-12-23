import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { POSMobileSearch } from "@/components/pos/pos-mobile-search";

vi.mock("@/components/pos/pos-customer-selector", () => ({ POSCustomerSelector: () => null }));

function heightClasses(element: HTMLElement): string[] {
  return element.className.split(/\s+/).filter((c) => /^(pointer-coarse:)?(h|size|rounded)-/.test(c)).sort();
}

describe("POS phone search row", () => {
  it("gives the scan button exactly the search field's height and radius, touch screens included", () => {
    render(
      <POSMobileSearch
        selectedCustomer={null}
        customers={[]}
        loadingCustomers={false}
        onSelectCustomer={() => {}}
        cartLength={0}
        searchTerm=""
        setSearchTerm={() => {}}
        handleKeyPress={() => {}}
        setIsMobileScannerOpen={() => {}}
      />,
    );

    const input = screen.getByPlaceholderText("Search products or SKU");
    const scan = screen.getByRole("button", { name: "Scan barcode" });

    expect(heightClasses(input)).toEqual(["h-10", "rounded-xl"]);
    expect(heightClasses(scan)).toEqual(["rounded-xl", "size-10"]);
  });
});
