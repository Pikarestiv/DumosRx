import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { currency: "NGN" } }),
}));

import { PaymentMethodsCard } from "@/components/analytics/payment-methods-card";

describe("PaymentMethodsCard", () => {
  it("lists each method with its amount and share of sales, largest first", () => {
    render(<PaymentMethodsCard breakdown={{ cash: 1700, card: 500, transfer: 400, credit: 300, other: 200 }} />);
    const rows = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(rows[0]).toContain("Cash");
    expect(rows[0]).toContain("₦1,700");
    expect(rows[0]).toContain("54.8%");
    expect(rows.find((r) => r?.includes("On credit"))).toContain("₦300");
  });

  it("leaves out methods nobody used", () => {
    render(<PaymentMethodsCard breakdown={{ cash: 1000, card: 0, transfer: 0, credit: 0, other: 0 }} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText(/POS \/ Card/)).toBeNull();
  });

  it("explains an empty period instead of drawing empty bars", () => {
    render(<PaymentMethodsCard breakdown={{ cash: 0, card: 0, transfer: 0, credit: 0, other: 0 }} />);
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    expect(screen.getByText(/No sales in this period/)).toBeTruthy();
  });

  it("says the method filter doesn't narrow this card", () => {
    render(<PaymentMethodsCard breakdown={{ cash: 10, card: 0, transfer: 0, credit: 0, other: 0 }} methodFiltered />);
    expect(screen.getByText(/payment method filter doesn't apply/i)).toBeTruthy();
  });
});
