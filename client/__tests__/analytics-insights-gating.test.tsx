import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const calls = { hours: vi.fn(), customers: vi.fn(), staff: vi.fn(), selling: vi.fn(), low: vi.fn(), expiry: vi.fn() };
vi.mock("@/lib/db/queries/analytics-insights", () => ({
  getSalesByHour: () => (calls.hours(), Promise.resolve([{ hour: 13, sales: 2, total: 500 }])),
  getCustomerSalesSummary: () => (calls.customers(), Promise.resolve(undefined)),
  getStaffSummary: () => (calls.staff(), Promise.resolve([])),
  getStockValueAtSellingPrice: () => (calls.selling(), Promise.resolve(0)),
}));
vi.mock("@/lib/db/queries/reports-extended", () => ({
  fetchLowStockReportData: () => (calls.low(), Promise.resolve([])),
  fetchNearExpiryReportData: () => (calls.expiry(), Promise.resolve([{ "Days Left": 10 }, { "Days Left": 80 }])),
}));

import { useAnalyticsInsights } from "@/lib/hooks/use-analytics-insights";

function run(tab: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useAnalyticsInsights("2026-12-01T00:00:00.000Z", "2026-12-31T00:00:00.000Z", tab), { wrapper });
}

describe("useAnalyticsInsights", () => {
  beforeEach(() => Object.values(calls).forEach((fn) => fn.mockClear()));

  it("reads only what the open tab shows", async () => {
    const { result } = run("sales");
    await waitFor(() => expect(result.current.busiest).toEqual([{ label: "12:00 PM – 03:00 PM", sales: 2, total: 500 }]));
    expect(calls.staff).not.toHaveBeenCalled();
    expect(calls.customers).not.toHaveBeenCalled();
    expect(calls.low).not.toHaveBeenCalled();
  });

  it("reads restocking and expiry on the stock tab, keeping only the next 60 days", async () => {
    const { result } = run("stock_batches");
    await waitFor(() => expect(result.current.expiringSoon).toHaveLength(1));
    expect(calls.low).toHaveBeenCalled();
    expect(calls.hours).not.toHaveBeenCalled();
  });
});
