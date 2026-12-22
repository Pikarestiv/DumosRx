import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { name: "Test Store", uppercase_display_enabled: 0 } }),
}));
vi.mock("@/lib/db/queries/reports", () => ({
  fetchSalesReportData: vi.fn(() => Promise.resolve([{ "Transaction #": "TXN-1", Date: "2026-12-22T13:43:00", Items: "panadol" }])),
  fetchStockBatchReportData: vi.fn(() => Promise.resolve([])),
  fetchProfitLossReportData: vi.fn(() => Promise.resolve([])),
  fetchCustomerReportData: vi.fn(() => Promise.resolve([])),
  fetchExpensesReportData: vi.fn(() => Promise.resolve([])),
  fetchTopSellersReportData: vi.fn(() => Promise.resolve([])),
}));

describe("report export date-time columns", () => {
  beforeEach(() => {
    localStorage.clear();
    useTimeFormatPreference.setState(useTimeFormatPreference.getInitialState(), true);
  });

  it("stay on 24-hour dd/MM/yyyy HH:mm under the default 12-hour display preference", async () => {
    expect(useTimeFormatPreference.getState().timeFormat).toBe("12h");
    const { useReportExport } = await import("@/lib/hooks/use-report-export");
    const { result } = renderHook(() => useReportExport());

    const rows = await result.current.getRows("sales");

    expect(rows[0].Date).toBe("22/12/2026 13:43");
  });
});
