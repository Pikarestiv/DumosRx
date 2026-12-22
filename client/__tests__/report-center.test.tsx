import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setLastSyncTime, STORAGE_KEYS } from "@/lib/storage-keys";

let searchParams = new URLSearchParams();
const push = vi.fn((href: string) => {
  searchParams = new URLSearchParams(href.split("?")[1]);
});
const replace = vi.fn((href: string) => {
  searchParams = new URLSearchParams(href.split("?")[1]);
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => searchParams,
}));

let denied: string[] = [];
vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: (key: string) => !denied.includes(key),
}));

let isDesktop = true;
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => isDesktop }));

vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { name: "Pikalocal Store", currency: "NGN", uppercase_display_enabled: 0 } }),
}));
vi.mock("@/lib/hooks/queries/use-users", () => ({
  useUsers: () => ({ data: [{ id: "u1", first_name: "Ada", last_name: "Obi", is_active: 1 }] }),
}));

let pendingCount = 0;
vi.mock("@/lib/db/queries/setup", () => ({ getSyncQueueCount: () => Promise.resolve(pendingCount) }));
vi.mock("@/lib/db/queries/sales", () => ({ getSaleByTransactionNumber: vi.fn() }));

const salesRows = [
  { "Transaction #": "TXN-1", Date: "2026-12-15", Cashier: "Ada Obi", "Payment Method": "cash", Total: 1000, Refunded: 0 },
  { "Transaction #": "TXN-2", Date: "2026-12-14", Cashier: "Ada Obi", "Payment Method": "card", Total: 5000, Refunded: 500 },
];
const fetchSalesReportData = vi.fn((..._args: unknown[]) => Promise.resolve(salesRows));
vi.mock("@/lib/db/queries/reports", () => ({
  fetchSalesReportData: (...args: unknown[]) => fetchSalesReportData(...args),
  fetchStockBatchReportData: () => Promise.resolve([{ Product: "Paracetamol", "Stock Qty": 10 }]),
  fetchProfitLossReportData: () => Promise.resolve([]),
  fetchCustomerReportData: () => Promise.resolve([]),
  fetchExpensesReportData: () => Promise.resolve([]),
  fetchTopSellersReportData: () => Promise.resolve([]),
}));

import { ReportCenter } from "@/components/reports/report-center";

function renderCenter() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const utils = render(
    <QueryClientProvider client={client}>
      <ReportCenter />
    </QueryClientProvider>,
  );
  const rerender = () =>
    utils.rerender(
      <QueryClientProvider client={client}>
        <ReportCenter />
      </QueryClientProvider>,
    );
  return { ...utils, rerender };
}

describe("ReportCenter", () => {
  beforeEach(() => {
    useTimeFormatPreference.getState().setTimeFormat("24h");
    searchParams = new URLSearchParams();
    denied = [];
    isDesktop = true;
    pendingCount = 0;
    localStorage.clear();
    fetchSalesReportData.mockClear();
    push.mockClear();
  });
  afterEach(cleanup);

  it("opens Detailed sales beside the list on desktop and totals its rows", async () => {
    renderCenter();
    expect(screen.getByRole("heading", { name: "Detailed sales" })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText("₦6,000").length).toBeGreaterThan(0));
    expect(screen.getByText("Gross sales")).toBeTruthy();
    expect(screen.getByText("₦3,000")).toBeTruthy();
    expect(screen.getAllByText("₦500").length).toBeGreaterThan(0);
  });

  it("shows money with the currency, short receipt numbers and a totals row in the table", async () => {
    renderCenter();
    await waitFor(() => expect(screen.getByText("Total · 2 rows")).toBeTruthy());
    expect(screen.getAllByText("₦6,000").length).toBeGreaterThan(0);
    expect(screen.getByText("…1")).toBeTruthy();
    expect(screen.queryByText("5000")).toBeNull();
  });

  it("hides Profit & loss from the list and from a shared link without view_financial_reports", () => {
    denied = ["view_financial_reports"];
    searchParams = new URLSearchParams("tab=reports&report=profit-loss");
    renderCenter();
    expect(screen.queryByRole("button", { name: "Profit & loss" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Detailed sales" })).toBeTruthy();
  });

  it("offers Print / Export only with export_reports", () => {
    renderCenter();
    expect(screen.getByRole("button", { name: /print \/ export/i })).toBeTruthy();
    cleanup();
    denied = ["export_reports"];
    renderCenter();
    expect(screen.queryByRole("button", { name: /print \/ export/i })).toBeNull();
  });

  it("shows only the filters a snapshot report takes", async () => {
    searchParams = new URLSearchParams("tab=reports&report=stock_batches");
    renderCenter();
    expect(screen.getByRole("heading", { name: "Inventory valuation" })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: /payment method/i })).toBeNull();
    await waitFor(() => expect(screen.getByText(/As at generation · Pikalocal Store/)).toBeTruthy());
  });

  it("carries period, staff, method and store on the generated line", async () => {
    renderCenter();
    await waitFor(() => expect(screen.getByText(/· All staff · All methods · Pikalocal Store$/)).toBeTruthy());
  });

  it("warns that unsynced changes from this device are in the figures", async () => {
    setLastSyncTime(new Date(2026, 11, 15, 14, 43).toISOString());
    pendingCount = 2;
    renderCenter();
    await waitFor(() =>
      expect(
        screen.getByText(
          "Data as of the 15/12/2026 14:43 sync. Includes 2 changes from this device that haven't synced yet.",
        ),
      ).toBeTruthy(),
    );
  });

  it("on mobile shows the list first, then the report on its own screen with a way back", () => {
    isDesktop = false;
    const { rerender } = renderCenter();
    expect(screen.queryByRole("heading", { name: "Detailed sales" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Top sellers" }));
    expect(push).toHaveBeenCalledWith("/reports?tab=reports&report=top_sellers", { scroll: false });
    rerender();
    expect(screen.getByRole("heading", { name: "Top sellers" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Back to all reports" }));
    rerender();
    expect(screen.queryByRole("heading", { name: "Top sellers" })).toBeNull();
  });

  it("explains an empty report and what to try next", async () => {
    fetchSalesReportData.mockResolvedValueOnce([]);
    renderCenter();
    await waitFor(() => expect(screen.getByText("Nothing in this report yet")).toBeTruthy());
    expect(screen.getByText(/Try a longer period, All staff or All methods/)).toBeTruthy();
    expect(screen.queryByText("Gross sales")).toBeNull();
  });

  it("turns recent exports into chips that reopen the report", () => {
    localStorage.setItem(
      STORAGE_KEYS.recentDownloads,
      JSON.stringify([
        { id: "1", name: "Top_Sellers.csv", type: "Top Sellers Report", generatedAt: "2026-12-15T10:00:00Z", sizeLabel: "1 KB" },
        { id: "2", name: "ProfitLoss.csv", type: "Profit & Loss", generatedAt: "2026-12-15T09:00:00Z", sizeLabel: "1 KB" },
      ]),
    );
    denied = ["view_financial_reports"];
    renderCenter();
    const chips = screen.getByText(/Recent ·/).parentElement;
    expect(chips?.textContent).toContain("Top sellers");
    expect(chips?.textContent).not.toContain("Profit");
  });
});
