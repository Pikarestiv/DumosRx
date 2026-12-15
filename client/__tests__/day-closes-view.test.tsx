import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let searchParams = new URLSearchParams("tab=daily_close");
const push = vi.fn((href: string) => {
  searchParams = new URLSearchParams(href.split("?")[1]);
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: push }),
  useSearchParams: () => searchParams,
}));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ storeProfile: { currency: "NGN" } }),
}));
vi.mock("@/lib/db/queries/setup", () => ({ getSyncQueueCount: () => Promise.resolve(0) }));
const summaries = vi.fn();
vi.mock("@/lib/db/queries/day-close-summaries", () => ({
  getDayCloseSummaries: (...args: unknown[]) => summaries(...args),
}));
vi.mock("@/components/reports/daily-close-report", () => ({
  DailyCloseReport: ({ reportDate }: { reportDate: string }) => <div>full summary for {reportDate}</div>,
}));

import { DayClosesView } from "@/components/reports/daily-close/day-closes-view";

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const ui = () => (
    <QueryClientProvider client={client}>
      <DayClosesView />
    </QueryClientProvider>
  );
  const utils = render(ui());
  return { ...utils, rerender: () => utils.rerender(ui()) };
}

describe("DayClosesView", () => {
  beforeEach(() => {
    searchParams = new URLSearchParams("tab=daily_close");
    push.mockClear();
    summaries.mockResolvedValue([
      { day: "2026-12-15", transactions: 3, totalSales: 2500, cashTaken: 1700, refunds: 0, staff: ["Ada Obi", "Bola Ade"] },
      { day: "2026-12-12", transactions: 1, totalSales: 200, cashTaken: 200, refunds: 150, staff: ["Bola Ade"] },
    ]);
  });
  afterEach(cleanup);

  it("lists each day with its totals and who sold, and totals the period", async () => {
    renderView();
    await waitFor(() => expect(screen.getByText(/3 sales · Ada Obi, Bola Ade/)).toBeTruthy());
    expect(screen.getByText("Days with activity")).toBeTruthy();
    expect(screen.getAllByText("₦2,700").length).toBeGreaterThan(0);
  });

  it("opens a day's full summary and comes back to the list", async () => {
    const { rerender } = renderView();
    const day = await screen.findByRole("button", { name: /Open Saturday 12\/12\/2026/ });
    fireEvent.click(day);
    expect(push).toHaveBeenCalledWith("/reports?tab=daily_close&day=2026-12-12", { scroll: false });
    rerender();
    expect(screen.getByText("full summary for 2026-12-12")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /All days/ }));
    rerender();
    expect(screen.queryByText(/full summary for/)).toBeNull();
  });

  it("explains an empty period", async () => {
    summaries.mockResolvedValue([]);
    renderView();
    await waitFor(() => expect(screen.getByText("No sales or refunds in this period")).toBeTruthy());
  });
});
