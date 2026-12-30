import { describe, it, expect } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import { profitMargin, profitMarginLabel, PROFIT_MARGIN_FORMULA } from "@/lib/utils/sale-line-profit";
import { buildProfitBreakdown } from "@/lib/utils/daily-close-breakdown";
import { ProfitLines } from "@/components/dashboard/store-today-cards";

const money = (n: number) => `₦${n.toLocaleString()}`;

describe("profit margin over sales after refunds, tax and uncosted items", () => {
  it("divides a heavy-refund day's profit by net sales, not gross", () => {
    const breakdown = buildProfitBreakdown({ grossSales: 100_000, refunds: 20_000, tax: 0, costOfGoods: 50_000, resellerPayouts: 0 });
    expect(breakdown.total).toBe(30_000);
    const margin = profitMargin(breakdown.total, 100_000 - 20_000 - 0 - 0);
    expect(margin).toBe(0.375);
    expect(profitMarginLabel(margin as number, true)).toBe("38% of net sales");
  });

  it("says of sales when the day had no refunds", () => {
    const breakdown = buildProfitBreakdown({ grossSales: 100_000, refunds: 0, tax: 0, costOfGoods: 62_500, resellerPayouts: 0 });
    expect(breakdown.total).toBe(37_500);
    expect(profitMarginLabel(profitMargin(breakdown.total, 100_000) as number, false)).toBe("38% of sales");
  });

  it("takes tax and sales of items with no cost price out of the base, as the profit does", () => {
    const breakdown = buildProfitBreakdown({ grossSales: 107_500, refunds: 0, tax: 7_500, costOfGoods: 60_000, resellerPayouts: 0, uncostedSales: 20_000 });
    expect(breakdown.total).toBe(20_000);
    expect(profitMargin(breakdown.total, 107_500 - 0 - 7_500 - 20_000)).toBe(0.25);
  });

  it("gives no percentage for an unknown profit or a base of zero or below", () => {
    expect(profitMargin(null, 80_000)).toBeNull();
    expect(profitMargin(0, 0)).toBeNull();
    expect(profitMargin(-500, -1_000)).toBeNull();
    expect(profitMargin(1_000, Number.NaN)).toBeNull();
    expect(profitMargin(0, 50_000)).toBe(0);
  });
});

describe("Profit today card line", () => {
  const profit = { amount: 30_000, margin: 0.375, uncostedProducts: 0, yesterday: null };

  it("reads N% of net sales with the formula for screen readers and on hover when there were refunds", () => {
    render(<ProfitLines profit={profit} refunded empty={false} money={money} />);
    expect(screen.getByTitle(PROFIT_MARGIN_FORMULA).textContent).toBe(`38% of net sales: ${PROFIT_MARGIN_FORMULA}`);
  });

  it("reads N% of sales with no refunds and shows nothing when the margin is not known", () => {
    const { rerender } = render(<ProfitLines profit={profit} refunded={false} empty={false} money={money} />);
    expect(screen.getByTitle(PROFIT_MARGIN_FORMULA).textContent).toBe(`38% of sales: ${PROFIT_MARGIN_FORMULA}`);
    rerender(<ProfitLines profit={{ ...profit, margin: null }} refunded={false} empty={false} money={money} />);
    expect(screen.queryByText(/% of/)).toBeNull();
  });
});
