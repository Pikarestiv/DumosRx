import { describe, it, expect } from "vitest";
import { getReportSummary } from "@/lib/utils/report-summary";

const byLabel = (summary: ReturnType<typeof getReportSummary>) =>
  Object.fromEntries(summary.map((s) => [s.label, s.value]));

describe("getReportSummary", () => {
  it("totals Detailed Sales into gross, count, average and refunded", () => {
    const summary = byLabel(
      getReportSummary("sales", [
        { Total: 1000, Refunded: 0 },
        { Total: 5200, Refunded: 200 },
        { Total: 1800, Refunded: null },
      ]),
    );
    expect(summary).toEqual({
      "Gross sales": 8000,
      Transactions: 3,
      "Average sale": 8000 / 3,
      Refunded: 200,
    });
  });

  it("counts only the filtered method's part of a split sale, refunds included", () => {
    const summary = byLabel(
      getReportSummary("sales", [
        { Total: 1000, "Paid by Method": 1000, Refunded: 0 },
        { Total: 1000, "Paid by Method": 700, Refunded: 500 },
      ]),
    );
    expect(summary["Gross sales"]).toBe(1700);
    expect(summary["Average sale"]).toBe(850);
    expect(summary.Refunded).toBe(350);
  });

  it("reports a zero average rather than NaN when no sales match", () => {
    const summary = byLabel(getReportSummary("sales", []));
    expect(summary["Average sale"]).toBe(0);
    expect(summary["Gross sales"]).toBe(0);
  });

  it("parses the fixed-point strings Profit & Loss rows carry", () => {
    const summary = byLabel(
      getReportSummary("profit-loss", [
        { Revenue: "1000.50", Expenses: "200.00", "Net Profit": "300.25" },
        { Revenue: "999.50", Expenses: "0.00", "Net Profit": "100.75" },
      ]),
    );
    expect(summary).toEqual({ Revenue: 2000, Expenses: 200, "Net profit": 401 });
  });

  it("shows net profit as unknown when any month's profit is unknown", () => {
    const summary = byLabel(
      getReportSummary("profit-loss", [
        { Revenue: "1000.00", Expenses: "0.00", "Net Profit": "400.00" },
        { Revenue: "500.00", Expenses: "0.00", "Net Profit": "Unknown" },
      ]),
    );
    expect(summary["Net profit"]).toBeNull();
    expect(summary.Revenue).toBe(1500);
  });

  it("leaves stock value out when the viewer cannot see cost columns", () => {
    const rows = [{ Product: "A", "Stock Qty": 4 }, { Product: "B", "Stock Qty": 6 }];
    const summary = byLabel(getReportSummary("stock_batches", rows));
    expect(summary).toEqual({ Products: 2, "Units in stock": 10 });
  });

  it("includes stock value when the rows carry it", () => {
    const rows = [{ "Stock Qty": 4, "Stock Value": 400 }, { "Stock Qty": 6, "Stock Value": null }];
    expect(byLabel(getReportSummary("stock_batches", rows))["Stock value"]).toBe(400);
  });

  it("sums what customers owe and their loyalty points", () => {
    const summary = byLabel(
      getReportSummary("customers", [
        { "Outstanding Balance": 5500, "Loyalty Points": 10 },
        { "Outstanding Balance": 0, "Loyalty Points": 5 },
      ]),
    );
    expect(summary).toEqual({ Customers: 2, "Owed to you": 5500, "Loyalty points": 15 });
  });

  it("totals expenses and top sellers", () => {
    expect(
      byLabel(getReportSummary("expenses", [{ Amount: 300 }, { Amount: 200 }])),
    ).toEqual({ "Total spent": 500, Expenses: 2 });
    expect(
      byLabel(
        getReportSummary("top_sellers", [
          { "Qty Sold": 3, Revenue: 300 },
          { "Qty Sold": 1, Revenue: 50 },
        ]),
      ),
    ).toEqual({ Revenue: 350, "Units sold": 4, Products: 2 });
  });
});
