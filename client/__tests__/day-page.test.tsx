import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";

let canSeeProfit = true;
vi.mock("@/lib/hooks/use-permissions", () => ({
  useHasPermission: (key: string) => (key === "view_financial_reports" ? canSeeProfit : true),
}));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeProfile: { name: "Pikalocal Store", currency: "NGN" } }) }));
vi.mock("@/lib/hooks/queries/use-users", () => ({
  useUsers: () => ({ data: [{ id: "u1", first_name: "Store1", last_name: "Cashier1" }] }),
}));

vi.mock("@/lib/hooks/use-report-freshness", () => ({ useReportFreshness: () => null }));
vi.mock("@/components/reports/daily-close/daily-close-sync-note", () => ({ DailyCloseSyncNote: () => null }));
vi.mock("@/components/pos/transaction-details-dialog", () => ({ TransactionDetailsDialog: () => null }));

const sales = [
  { id: "s1", transaction_number: "TXN-AAAA1111", item_names: "visita soap big||5ml syringe", user_id: "u1", payment_method: "cash", total_amount: 1000, transaction_date: "2026-12-15T09:00:00.000Z", payment_details: null, change_given: 0 },
  { id: "s2", transaction_number: "TXN-BBBB2222", user_id: "u1", payment_method: "mixed", total_amount: 1000, transaction_date: "2026-12-15T10:00:00.000Z", payment_details: JSON.stringify({ splits: [{ method: "cash", amount: 800 }, { method: "transfer", amount: 300 }] }), change_given: 100 },
  { id: "s3", transaction_number: "TXN-CCCC3333", user_id: "u1", payment_method: "credit", total_amount: 400, transaction_date: "2026-12-15T11:00:00.000Z", payment_details: null, change_given: 0 },
];
const breakdown = (total: number) => ({ lines: [{ label: "Cash received from customers", amount: total }], total });

vi.mock("@/lib/hooks/use-daily-close-data", () => ({
  useDailyCloseData: () => ({
    currencyCode: "NGN",
    salesToday: sales,
    returnsToday: [],
    aggregatedTotals: { refunds: 200, total: 2200 },
    cashExpenses: 0,
    totalProfit: 900,
    profitAfterExpenses: 700,
    netCashExpected: 1700,
    profitBreakdown: breakdown(900),
    profitAfterExpensesBreakdown: breakdown(700),
    netCashBreakdown: breakdown(1700),
    topSellingMeds: [{ name: "Visita Soap Big", quantity: 2, revenue: 2400 }],
    profitKnown: true,
    exportToCSV: vi.fn(),
  }),
}));

import { DayPage } from "@/components/reports/daily-close/day-page";

const onDayChange = vi.fn();
const renderPage = (day = "2026-12-14") =>
  render(<DayPage day={day} today="2026-12-15" onDayChange={onDayChange} onBack={() => {}} />);

describe("DayPage", () => {
  beforeEach(() => {
    canSeeProfit = true;
    onDayChange.mockClear();
  });
  afterEach(cleanup);

  it("shows nine tappable numbers with split sales counted under each method", () => {
    renderPage();
    const metric = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label} ₦`) });
    expect(within(metric("Total sales")).getByText("₦2,400")).toBeTruthy();
    expect(within(screen.getByText("Sales after refunds").closest("li") as HTMLElement).getByText("₦2,200")).toBeTruthy();
    expect(within(metric("Cash")).getByText("₦1,700")).toBeTruthy();
    expect(within(metric("Transfer")).getByText("₦300")).toBeTruthy();
    expect(within(metric("On credit")).getByText("₦400")).toBeTruthy();
    expect(within(metric("Cash expected in tills")).getByText("₦1,700")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Profit (before|after) expenses/ })).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Mon 14/12/2026" })).toBeTruthy();
  });

  it("hides both profit numbers without view_financial_reports", () => {
    canSeeProfit = false;
    renderPage();
    expect(screen.queryByRole("button", { name: /Profit/ })).toBeNull();
  });

  it("steps to the previous and next day, but not past today", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
    expect(onDayChange).toHaveBeenCalledWith("2026-12-13");
    fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    expect(onDayChange).toHaveBeenCalledWith("2026-12-15");
    cleanup();
    renderPage("2026-12-15");
    expect((screen.getByRole("button", { name: "Next day" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("opens the cash sales list including the split sale", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /^Cash ₦/ }));
    expect(screen.getByText("Sales on 14/12/2026")).toBeTruthy();
    expect(screen.getByText("…AAAA1111")).toBeTruthy();
    expect(screen.getByText("VISITA SOAP BIG, 5ML SYRINGE")).toBeTruthy();
    expect(screen.getAllByText("Split").length).toBeGreaterThan(0);
    expect(screen.getByText("…BBBB2222")).toBeTruthy();
    expect(screen.queryByText("CCCC3333")).toBeNull();
  });

  it("opens the cash expected calculation line by line", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /^Cash expected in tills/ }));
    expect(screen.getByText("Cash received from customers")).toBeTruthy();
    expect(screen.getByText(/opening floats are not recorded/)).toBeTruthy();
  });
});
