import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const dataCalls: unknown[][] = [];
let role = "sales_staff";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("day=2026-12-14") }));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => ({ user: { id: "u1", role, first_name: "Store1", last_name: "Cashier1" }, permissionGroup: null }) }));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeProfile: { name: "Pikalocal Store", currency: "NGN", uppercase_display_enabled: 0 } }) }));
vi.mock("@/lib/hooks/use-report-freshness", () => ({ useReportFreshness: () => null }));
vi.mock("@/components/reports/daily-close/daily-close-sync-note", () => ({ DailyCloseSyncNote: () => null }));
vi.mock("@/components/pos/transaction-details-dialog", () => ({ TransactionDetailsDialog: () => null }));
vi.mock("@/lib/hooks/use-daily-close-data", () => ({
  useDailyCloseData: (...args: unknown[]) => {
    dataCalls.push(args);
    return {
      currencyCode: "NGN",
      salesToday: [
        { id: "s1", transaction_number: "TXN-AAAA1111", user_id: "u1", payment_method: "cash", total_amount: 1500, transaction_date: "2026-12-14T09:00:00.000Z", item_names: "Visita Soap Big||5ml Syringe" },
      ],
      returnsToday: [],
      aggregatedTotals: { refunds: 0 },
      cashExpenses: 100,
      netCashExpected: 1350,
      netCashBreakdown: { lines: [{ label: "Cash received from customers", amount: 1500 }, { label: "Cash expenses paid out", amount: -100, paidOut: true }, { label: "Spot-sourced stock purchased", amount: -50, paidOut: true }], total: 1350 },
    };
  },
}));

import MyDayPage from "@/app/(dashboard)/my-day/page";

describe("My day (staff Daily Close)", () => {
  afterEach(() => {
    cleanup();
    role = "sales_staff";
    dataCalls.length = 0;
  });

  it("reads only the signed-in staff member's sales for the linked day, with profit off", () => {
    render(<MyDayPage />);
    expect(dataCalls[0]).toEqual(["2026-12-14", false, "u1", true]);
    expect(screen.getByRole("heading", { name: "Mon 14/12/2026" })).toBeTruthy();
    expect(screen.getByText("Visita Soap Big, 5ml Syringe")).toBeTruthy();
    expect(screen.queryByText(/Profit/)).toBeNull();
  });

  it("shows Paid out as the same expenses plus drawer-paid stock that Cash expected deducts", () => {
    render(<MyDayPage />);
    const tile = screen.getByText("Paid out").parentElement as HTMLElement;
    expect(tile.textContent).toContain("₦150");
    expect(tile.textContent).toContain("expenses and stock paid from the drawer");
  });

  it("says the float isn't recorded rather than inventing one", () => {
    render(<MyDayPage />);
    expect(screen.getByText(/doesn't record\s+floats yet/)).toBeTruthy();
  });

  it("shares the day with the owner through a WhatsApp link", () => {
    render(<MyDayPage />);
    const link = screen.getByRole("link", { name: /Send to owner on WhatsApp/ }) as HTMLAnchorElement;
    expect(link.href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(link.href)).toContain("Cash from my sales to hand in: ₦1,350");
  });

  it("opens for default sales staff, who sell but don't hold Run Daily close", () => {
    render(<MyDayPage />);
    expect(screen.getByRole("heading", { name: "Mon 14/12/2026" })).toBeTruthy();
    expect(screen.queryByText(/doesn't include selling/)).toBeNull();
  });

  it("explains instead of showing data to a role that neither sells nor runs Daily Close", () => {
    role = "auditor";
    render(<MyDayPage />);
    expect(screen.getByText(/doesn't include selling/)).toBeTruthy();
    expect(dataCalls).toHaveLength(0);
  });
});
