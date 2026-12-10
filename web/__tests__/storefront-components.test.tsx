import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { StoreBranchSelector } from "@/components/storefront/store-branch-selector";
import { StoreOrderTracker } from "@/components/storefront/store-order-tracker";
import { StorePrescriptionForm } from "@/components/storefront/store-prescription-form";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/s/demo",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/store/use-cart-store", () => ({
  useCart: () => ({
    items: [],
    clearCart: vi.fn(),
  }),
}));

describe("StoreBranchSelector", () => {
  it("renders nothing when only 1 branch exists", () => {
    const { container } = render(
      <StoreBranchSelector
        branches={[{ id: "b1", name: "Main Branch", is_primary: true }]}
        selectedBranchId="b1"
        storeSlug="demo"
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders branch selector button when multiple branches exist", () => {
    render(
      <StoreBranchSelector
        branches={[
          { id: "b1", name: "Main Branch", is_primary: true },
          { id: "b2", name: "Victoria Island", is_primary: false },
        ]}
        selectedBranchId="b1"
        storeSlug="demo"
      />
    );
    expect(screen.getByRole("button", { name: /main branch/i })).toBeDefined();
  });
});

describe("StoreOrderTracker", () => {
  it("renders tracker search form with input", () => {
    render(<StoreOrderTracker storeSlug="demo" />);
    expect(screen.getByPlaceholderText(/DRX-SF-/i)).toBeDefined();
    expect(screen.getByRole("button", { name: /track/i })).toBeDefined();
  });

  it("handles empty submission gracefully", () => {
    render(<StoreOrderTracker storeSlug="demo" />);
    const submitBtn = screen.getByRole("button", { name: /track/i });
    fireEvent.click(submitBtn);
    expect(screen.getByPlaceholderText(/DRX-SF-/i)).toBeDefined();
  });

  it("nests child add-ons indented under their parent line when tracking an order", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          order: {
            id: "ord-1",
            order_number: "DRX-SF-9999",
            order_status: "pending",
            payment_status: "pending",
            payment_method: "in_store",
            fulfilment_method: "pickup",
            subtotal: "5500.00",
            delivery_fee: "0.00",
            total_amount: "5500.00",
            created_at: "2026-12-06T10:00:00Z",
            customer_name: "Ada",
            delivery_address: null,
            items: [
              { id: "line-1", parent_line_id: null, product_name: "Chicken Pizza", quantity: 1, unit_price: "5000.00", subtotal: "5000.00", is_service: false },
              { id: "line-2", parent_line_id: "line-1", product_name: "Extra Cheese", quantity: 1, unit_price: "500.00", subtotal: "500.00", is_service: false },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    try {
      render(<StoreOrderTracker storeSlug="demo" store={{ id: "s1", name: "Demo", currency: "NGN" }} />);
      fireEvent.change(screen.getByPlaceholderText(/DRX-SF-/i), { target: { value: "DRX-SF-9999" } });
      fireEvent.click(screen.getByRole("button", { name: /track/i }));

      const addonText = await screen.findByText("+ Extra Cheese");
      expect(addonText.closest("li")?.className).toContain("pl-5");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("StorePrescriptionForm", () => {
  it("renders patient information inputs and upload button", () => {
    render(
      <StorePrescriptionForm
        storeSlug="demo"
        branches={[{ id: "b1", name: "Main Branch" }]}
      />
    );
    expect(screen.getByPlaceholderText(/Mary Okonkwo/i)).toBeDefined();
    expect(screen.getByPlaceholderText(/08012345678/i)).toBeDefined();
    expect(screen.getByRole("button", { name: /submit prescription/i })).toBeDefined();
  });
});
