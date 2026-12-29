import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let searchParams = new URLSearchParams();
let session: { user: { id: string; role: string }; permissionGroup: { permissions: string[]; userId: string } | null };
const push = vi.fn();
const replace = vi.fn();
const summaries = vi.fn();
const dayData = vi.fn();
const cashExpenses = vi.fn();
const attributable = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, prefetch: vi.fn() }),
  useSearchParams: () => searchParams,
}));
vi.mock("next/dynamic", () => ({ default: () => () => <div>analytics-panel</div> }));
vi.mock("@/lib/context/auth-context", () => ({ useAuth: () => session }));
vi.mock("@/lib/context/store-context", () => ({
  useStore: () => ({ t: (s: string) => s, storeType: "retail", storeProfile: { name: "Pikalocal Store", currency: "NGN" } }),
}));
vi.mock("@/components/dashboard/locked-module-overlay", () => ({ LockedModuleOverlay: () => null }));
vi.mock("@/components/reports/report-center", () => ({ ReportCenter: () => <div>report-center-panel</div> }));
vi.mock("@/lib/hooks/queries/use-users", () => ({ useUsers: () => ({ data: [] }) }));
vi.mock("@/lib/hooks/use-report-freshness", () => ({ useReportFreshness: () => null }));
vi.mock("@/components/reports/daily-close/daily-close-sync-note", () => ({ DailyCloseSyncNote: () => null }));
vi.mock("@/components/pos/transaction-details-dialog", () => ({ TransactionDetailsDialog: () => null }));
vi.mock("@/lib/db/queries/day-close-summaries", () => ({
  getDayCloseSummaries: (...args: unknown[]) => summaries(...args),
}));
vi.mock("@/lib/db/queries/sales", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDailyCloseData: (...args: unknown[]) => dayData(...args),
}));
vi.mock("@/lib/db/queries/finance", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getCashExpensesForDate: (...args: unknown[]) => cashExpenses(...args),
  getExpensesAttributableToDate: (...args: unknown[]) => attributable(...args),
}));
vi.mock("@/lib/db/queries/setup", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getPaymentAccounts: () => Promise.resolve([]),
}));

import ReportsPage from "@/app/(dashboard)/reports/page";

function signIn(role: string, permissions?: string[]) {
  session = { user: { id: "u1", role }, permissionGroup: permissions ? { permissions, userId: "u1" } : null };
}

function renderPage(query: string) {
  searchParams = new URLSearchParams(query);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <ReportsPage />
    </QueryClientProvider>,
  );
}

function expectNoStoreData() {
  expect(summaries).not.toHaveBeenCalled();
  expect(dayData).not.toHaveBeenCalled();
  expect(cashExpenses).not.toHaveBeenCalled();
  expect(attributable).not.toHaveBeenCalled();
  expect(screen.queryByRole("heading", { name: "Daily close" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Print \/ Export/i })).toBeNull();
}

describe("store-wide Daily close access (A-573)", () => {
  beforeEach(() => {
    push.mockReset();
    replace.mockReset();
    summaries.mockReset().mockResolvedValue([]);
    dayData.mockReset().mockResolvedValue({ salesToday: [], itemsToday: [], returnsToday: [], returnItemsToday: [] });
    cashExpenses.mockReset().mockResolvedValue(0);
    attributable.mockReset().mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("opens a specific day for the owner and loads that day", async () => {
    signIn("store_owner");
    renderPage("tab=daily_close&day=2026-12-20");
    await waitFor(() => expect(dayData).toHaveBeenCalledWith("2026-12-20", "retail", undefined, expect.anything()));
    expect(replace).not.toHaveBeenCalled();
  });

  it("opens the list of days for an auditor, who holds view_reports", async () => {
    signIn("auditor");
    renderPage("tab=daily_close&view=days");
    await waitFor(() => expect(summaries).toHaveBeenCalled());
    expect(screen.getByRole("heading", { name: "Daily close" })).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("sends a cashier who types the link to My day, keeping the day, without loading store data", async () => {
    signIn("sales_staff");
    renderPage("tab=daily_close&day=2026-12-20");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/my-day?day=2026-12-20"));
    expect(push).not.toHaveBeenCalled();
    expectNoStoreData();
  });

  it("sends a cashier opening the list of days to My day", async () => {
    signIn("sales_staff");
    renderPage("tab=daily_close&view=days");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/my-day"));
    expectNoStoreData();
  });

  it("sends a cashier opening Reports with no tab to My day instead of Daily close", async () => {
    signIn("sales_staff");
    renderPage("");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/my-day"));
    expectNoStoreData();
  });

  it("sends a custom role with only run_daily_close to My day", async () => {
    signIn("sales_staff", ["run_daily_close"]);
    renderPage("tab=daily_close");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/my-day"));
    expectNoStoreData();
  });

  it("tells a role with neither selling nor reports that it has no access, and loads nothing", async () => {
    signIn("sales_staff", ["manage_customers"]);
    renderPage("tab=daily_close&day=2026-12-20");
    expect(await screen.findByText("You don't have access to reports")).toBeTruthy();
    expect(screen.getByText(/Ask an owner or admin for 'View reports'/)).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
    expectNoStoreData();
  });
});
