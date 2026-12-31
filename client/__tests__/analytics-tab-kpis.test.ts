import { describe, it, expect } from "vitest";
import { profitKpis, salesKpis, stockKpis } from "@/components/analytics/tab-kpis";

const money = (n: number) => `₦${Math.round(n)}`;
const byLabel = (kpis: { label: string; value: string; sub?: string }[]) => Object.fromEntries(kpis.map((k) => [k.label, k]));

describe("analytics tab headline numbers", () => {
  it("names the best day from the daily bars and says when the period is too long", () => {
    const daily = [
      { day: "2026-12-14", label: "14/12", total: 600, transactions: 1 },
      { day: "2026-12-15", label: "15/12", total: 1800, transactions: 3 },
    ];
    const sales = byLabel(salesKpis({ netSales: 2400, transactions: 4, average: 600, refunds: 0, daily }, money));
    expect(sales["Best day"]).toMatchObject({ value: "₦1800", sub: "Tue 15/12/2026" });
    expect(sales.Refunds.sub).toBe("none this period");
    expect(byLabel(salesKpis({ netSales: 0, transactions: 0, average: 0, refunds: 0, daily: null }, money))["Best day"].sub).toBe("pick 92 days or fewer");
  });

  it("shows profit as a share of sales and flags a loss", () => {
    const profit = byLabel(profitKpis({ netSales: 1000, refunds: 0, uncostedRevenue: 0, grossProfit: 400, expenses: 600, netProfit: -200 }, money));
    expect(profit["Gross profit"].sub).toBe("40% of sales");
    expect(profit["Net profit"]).toMatchObject({ value: "₦-200", tone: "bad" });
    expect(byLabel(profitKpis({ netSales: 1000, refunds: 0, uncostedRevenue: 0, grossProfit: null, expenses: 0, netProfit: null }, money))["Net profit"].value).toBe("Unknown");
  });

  it("puts profit over net sales without the uncosted items, and says net sales when there were refunds", () => {
    const profit = byLabel(profitKpis({ netSales: 80_000, refunds: 20_000, uncostedRevenue: 0, grossProfit: 30_000, expenses: 10_000, netProfit: 20_000 }, money));
    expect(profit["Gross profit"].sub).toBe("38% of net sales");
    expect(profit["Net profit"].sub).toBe("25% of net sales");
    const uncosted = byLabel(profitKpis({ netSales: 100_000, refunds: 0, uncostedRevenue: 20_000, grossProfit: 20_000, expenses: 0, netProfit: 20_000 }, money));
    expect(uncosted["Gross profit"].sub).toBe("25% of sales");
    const allUncosted = byLabel(profitKpis({ netSales: 5_000, refunds: 0, uncostedRevenue: 5_000, grossProfit: null, expenses: 0, netProfit: null }, money));
    expect(allUncosted["Gross profit"].sub).toBe("unknown share");
  });

  it("counts out-of-stock apart from running low and hides cost without permission", () => {
    const restock = [{ Status: "Out of stock" }, { Status: "Low" }, { Status: "Low" }];
    const expiring = [{ "Cost Value": 300 }];
    const withCost = byLabel(stockKpis({ costValue: 5000, sellingValue: 9000, restock, expiringSoon: expiring, canViewCost: true }, money));
    expect(withCost["Out of stock"]).toMatchObject({ value: "1", sub: "+ 2 running low" });
    expect(withCost["Expiring in 60 days"].sub).toBe("₦300 at cost");
    const noCost = stockKpis({ costValue: 5000, sellingValue: 9000, restock, expiringSoon: expiring, canViewCost: false }, money);
    expect(noCost.map((k) => k.label)).not.toContain("Stock value at cost");
    expect(JSON.stringify(noCost)).not.toContain("300");
  });
});
