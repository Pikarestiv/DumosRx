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
vi.mock("@/components/reports/daily-close/day-page", () => ({
  DayPage: ({ day, onBack }: { day: string; onBack: () => void }) => (
    <div>
      full summary for {day}
      <button onClick={onBack}>All days</button>
    </div>
  ),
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
    summaries.mockClear();
    searchParams = new URLSearchParams("tab=daily_close&view=days");
    push.mockClear();
    summaries.mockResolvedValue([
      { day: "2026-12-15", transactions: 3, totalSales: 2500, cash: 1700, transfer: 300, card: 500, credit: 0, refunds: 0, paidOut: 200 },
      { day: "2026-12-14", transactions: 0, totalSales: 0, cash: 0, transfer: 0, card: 0, credit: 0, refunds: 0, paidOut: 0 },
      { day: "2026-12-12", transactions: 1, totalSales: 200, cash: 200, transfer: 0, card: 0, credit: 0, refunds: 150, paidOut: 0 },
    ]);
  });
  afterEach(cleanup);

  it("lists every day by payment method, quiet days included, and totals the period", async () => {
    renderView();
    await waitFor(() => expect(screen.getByText("Days with sales (of 3)")).toBeTruthy());
    expect(screen.getAllByText("No sales").length).toBeGreaterThan(0);
    expect(screen.getByText("Cash taken, before refunds")).toBeTruthy();
    expect(screen.getAllByText("₦2,700").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /View Monday 14\/12\/2026/ })).toBeTruthy();
  });

  it("lands on today's close, not the list", () => {
    searchParams = new URLSearchParams("tab=daily_close");
    renderView();
    expect(screen.getByText(/full summary for \d{4}-\d{2}-\d{2}/)).toBeTruthy();
    expect(summaries).not.toHaveBeenCalled();
  });

  it("goes back to today from the list", async () => {
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: "Back to today" }));
    expect(push).toHaveBeenCalledWith("/reports?tab=daily_close", { scroll: false });
  });

  it("opens a day's full summary and comes back to the list", async () => {
    const { rerender } = renderView();
    const day = await screen.findByRole("button", { name: /View Saturday 12\/12\/2026/ });
    fireEvent.click(day);
    expect(push).toHaveBeenCalledWith("/reports?tab=daily_close&day=2026-12-12", { scroll: false });
    rerender();
    expect(screen.getByText("full summary for 2026-12-12")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /All days/ }));
    expect(push).toHaveBeenLastCalledWith("/reports?tab=daily_close&view=days", { scroll: false });
    rerender();
    expect(screen.queryByText(/full summary for/)).toBeNull();
  });

  it("explains an empty period", async () => {
    summaries.mockResolvedValue([]);
    renderView();
    await waitFor(() => expect(screen.getByText("No sales or refunds in this period")).toBeTruthy());
  });
});
