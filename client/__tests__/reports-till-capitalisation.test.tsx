import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, renderHook } from "@testing-library/react";

let uppercase = 0;
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { currency: "NGN", uppercase_display_enabled: uppercase } }),
}));
vi.mock("@/lib/db/queries/reports", () => ({
  fetchSalesReportData: vi.fn(() => Promise.resolve([{ "Transaction #": "TXN-1", Items: "2 sure liquid wash s/s ×2, 5ml syringe ×1" }])),
  fetchStockBatchReportData: vi.fn(() => Promise.resolve([])),
  fetchProfitLossReportData: vi.fn(() => Promise.resolve([])),
  fetchCustomerReportData: vi.fn(() => Promise.resolve([])),
  fetchExpensesReportData: vi.fn(() => Promise.resolve([])),
  fetchTopSellersReportData: vi.fn(() => Promise.resolve([])),
}));

import { StockBatchInsightsTab } from "@/components/analytics/stock-batch-insights-tab";
import { useReportExport } from "@/lib/hooks/use-report-export";

const restock = [{ Product: "2 sure liquid wash s/s", "In Stock": 0, "Reorder Level": 5, Unit: "Unit", Status: "Out of stock" }];
const expiring = [{ Product: "amoxil 500mg", Batch: "B1", Qty: 3, "Days Left": 10, "Expiry Date": "2026-12-25" }];

describe("product names in the Reporting Center follow the till's capitalisation rule", () => {
  beforeEach(() => {
    uppercase = 0;
  });

  it("capitalises each word on the Stock tab when the store doesn't use capitals", () => {
    render(<StockBatchInsightsTab kpis={[]} restock={restock} expiringSoon={expiring} salesByCategory={[]} />);
    expect(screen.getByText("2 Sure Liquid Wash S/S")).toBeTruthy();
    expect(screen.getByText("Amoxil 500mg")).toBeTruthy();
  });

  it("shows capitals on the Stock tab when the store uses capitals, like the till", () => {
    uppercase = 1;
    render(<StockBatchInsightsTab kpis={[]} restock={restock} expiringSoon={expiring} salesByCategory={[]} />);
    expect(screen.getByText("2 SURE LIQUID WASH S/S")).toBeTruthy();
    expect(screen.getByText("AMOXIL 500MG")).toBeTruthy();
  });

  it("applies the same rule to the items on Detailed Sales rows", async () => {
    const { result } = renderHook(() => useReportExport());
    const rows = await result.current.getRows("sales");
    expect(rows[0].Items).toBe("2 Sure Liquid Wash S/S ×2, 5ml Syringe ×1");
  });
});
