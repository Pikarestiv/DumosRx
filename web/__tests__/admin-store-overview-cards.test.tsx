import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { asAdmin, resetStores } from "./helpers/admin-stores";
import { detail, detailStore, renderStorePage } from "./helpers/admin-store-detail";
import type { AdminStoreDetail, AdminStoreOverview } from "@/lib/types/admin-store-detail";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./helpers/nav-mock")).navigationMock());

const overview = (over: Partial<AdminStoreOverview> = {}): AdminStoreOverview => ({
  timezone: "Africa/Lagos",
  as_of: null,
  today: { count: 18 },
  last_30: { count: 1248 },
  all_time: { count: 3098, first_sale_at: null },
  daily: Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, count: i })),
  monthly: ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map((month, i) => ({ month, count: i * 100 })),
  count_change_pct: -2.4,
  ...over,
});

const section = async (name: string) => (await screen.findByRole("heading", { name })).closest("section") as HTMLElement;

const staffRow = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `Staff ${id}`,
  email: `${id}@x.com`,
  role: "Sales staff",
  status: "Active",
  lastSyncedAt: "4 min ago",
  lastSyncDeviceId: `DRX-${id}`,
  lastSyncDeviceLabel: "Main till",
  ...over,
});

const page = (over: Partial<AdminStoreDetail> = {}) => renderStorePage(detailStore({ overview: overview(), ...over }));

describe("Store overview cards", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-23T10:00:00+00:00"));
    Element.prototype.hasPointerCapture = Element.prototype.hasPointerCapture || (() => false);
    Element.prototype.scrollIntoView = () => {};
    resetStores();
    detail.staff = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("swaps the chart from 30 daily buckets to 6 monthly ones, today's bucket marked as so far", async () => {
    const user = userEvent.setup();
    page();
    const chart = await section("Sales a day");

    expect(within(chart).getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");
    expect(within(within(chart).getByRole("table")).getAllByRole("row")).toHaveLength(31);
    expect(within(chart).getByRole("rowheader", { name: "30/11/2026 (so far)" })).toBeInTheDocument();

    await user.click(within(chart).getByRole("button", { name: "6 months" }));

    expect(within(chart).getByRole("heading", { name: "Sales a month" })).toBeInTheDocument();
    expect(within(within(chart).getByRole("table")).getAllByRole("row")).toHaveLength(7);
    expect(within(chart).getByRole("rowheader", { name: "December 2026 (so far)" })).toBeInTheDocument();
  });

  it("says how the last 30 days compare with the 30 before, and nothing when that is unknown", async () => {
    const first = page();
    expect(within(await section("Sales a day")).getByText("2% less than the 30 days before.")).toBeInTheDocument();
    first.unmount();

    page({ overview: overview({ count_change_pct: null }) });
    expect(within(await section("Sales a day")).queryByText(/the 30 days before/)).not.toBeInTheDocument();
  });

  it("shows the plan with its list price and how long it is paid for", async () => {
    page();
    const plan = await section("Plan");

    expect(within(plan).getByText("Pro")).toBeInTheDocument();
    expect(await within(plan).findByText("₦8,000 a month")).toBeInTheDocument();
    expect(within(plan).getByText("Paid to 17/01/2027, 25 days from now.")).toBeInTheDocument();
  });

  it("leaves the price out for a non-naira store or an unknown billing cycle", async () => {
    const first = page({ currency: "XAF" });
    expect(within(await section("Plan")).queryByText(/a month/)).not.toBeInTheDocument();
    first.unmount();

    page({ plan_summary: { name: "pro", state: "active", is_trial: false, ends_at: "2027-01-17T10:00:00+00:00", paid_to: "2027-01-17T10:00:00+00:00", billing_cycle: null } });
    expect(within(await section("Plan")).queryByText(/a month/)).not.toBeInTheDocument();
  });

  it("says when a trial ends", async () => {
    page({ plan_summary: { name: "pro", state: "trialing", is_trial: true, ends_at: "2026-12-26T10:00:00+00:00", billing_cycle: null } });
    const plan = await section("Plan");

    expect(within(plan).getByText("Pro trial")).toBeInTheDocument();
    expect(within(plan).getByText("Ends 26/12/2026, 3 days from now.")).toBeInTheDocument();
  });

  it("shows what the owner paid DumosRx only with billing_summary, one line per currency", async () => {
    const none = page();
    expect(within(await section("Plan")).queryByRole("button", { name: "See payments" })).not.toBeInTheDocument();
    none.unmount();

    const empty = page({ billing_summary: { paid_by_currency: [], payments_count: 0 } });
    expect(within(await section("Plan")).getByText("Nothing paid to DumosRx yet.")).toBeInTheDocument();
    empty.unmount();

    const one = page({ billing_summary: { paid_by_currency: { NGN: 24000 }, payments_count: 3 } });
    expect(within(await section("Plan")).getByText("Paid DumosRx ₦24,000 so far, in 3 payments.")).toBeInTheDocument();
    one.unmount();

    page({ billing_summary: { paid_by_currency: { NGN: 24000, XAF: 5000 }, payments_count: 4 }, owner_store_count: 2 });
    const plan = await section("Plan");
    expect(within(plan).getByText("Paid DumosRx ₦24,000 so far across their 2 stores.")).toBeInTheDocument();
    expect(within(plan).getByText("Paid DumosRx XAF 5,000 so far across their 2 stores.")).toBeInTheDocument();
    expect(within(plan).getByText("4 payments in all.")).toBeInTheDocument();
  });

  it("opens the existing Change plan and Billing history dialogs from the plan card", async () => {
    const user = userEvent.setup({ advanceTimers: () => undefined });
    page({ billing_summary: { paid_by_currency: { NGN: 24000 }, payments_count: 3 } });
    const plan = await section("Plan");

    await user.click(within(plan).getByRole("button", { name: "Change plan" }));
    expect(await screen.findByRole("dialog", { name: "Change plan" })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(within(plan).getByRole("button", { name: "See payments" }));
    expect(await screen.findByRole("dialog", { name: /Billing History/ })).toBeInTheDocument();
  });

  it("hides Change plan without grant_trials", async () => {
    asAdmin("platform_admin", ["view_platform_data"]);
    page();

    expect(within(await section("Plan")).queryByRole("button", { name: "Change plan" })).not.toBeInTheDocument();
  });

  it("lists the owner and staff with their device, leaves support logins out, and counts the rest", async () => {
    detail.staff = [staffRow("1"), staffRow("2", { lastSyncedAt: null }), staffRow("3", { lastSyncDeviceLabel: null }), staffRow("4"), staffRow("5"), staffRow("6"), staffRow("sup", { name: "Support Person", is_support_login: true })];
    page();
    const people = within(await section("People"));

    expect(people.getByRole("link", { name: "Open owner" })).toHaveAttribute("href", "/admin/users/details?id=owner-1");
    expect(people.getByText("Signed in 2 weeks ago")).toBeInTheDocument();
    expect(await people.findByText("Staff 1")).toBeInTheDocument();
    expect(people.getAllByText("On Main till, 4 min ago").length).toBeGreaterThan(0);
    expect(people.getByText("Never synced")).toBeInTheDocument();
    expect(people.getByText("On Unnamed device, 4 min ago")).toBeInTheDocument();
    expect(people.queryByText(/DRX-/)).not.toBeInTheDocument();
    expect(people.queryByText("Support Person")).not.toBeInTheDocument();
    expect(people.queryByText("Staff 6")).not.toBeInTheDocument();
    expect(people.getByText("and 1 more")).toBeInTheDocument();
    expect(people.queryByText(/support access/)).not.toBeInTheDocument();
  });

  it("says an owner who has never signed in has never signed in", async () => {
    const base = detailStore();
    page({ owner: base.owner ? { ...base.owner, last_login_human: "Never" } : null });
    const people = within(await section("People"));

    expect(people.getByText("Never signed in")).toBeInTheDocument();
    expect(people.queryByText("Signed in Never")).not.toBeInTheDocument();
  });

  it("tells the viewer when their own support login is attached to the store", async () => {
    page({ support_access: { count: 1, includes_viewer: true } });

    expect(within(await section("People")).getByText("You also have support access to this store. It isn't counted as staff.")).toBeInTheDocument();
  });

  it("lists what is in the store, with stock counts and adjustments for 30 days and in all", async () => {
    page();
    const store = within(await section("In the store"));

    expect(store.getByText("1,412 in 36 categories")).toBeInTheDocument();
    expect(store.getByText("186 in the last 30 days")).toBeInTheDocument();
    expect(store.getByText("2,794 in all")).toBeInTheDocument();
    expect(store.getByText("412 in the last 30 days")).toBeInTheDocument();
    expect(store.getByText("3,241 in all")).toBeInTheDocument();
  });

  it("leaves Adjustments out when an older server does not send them, and drops the old money cards", async () => {
    const base = detailStore();
    const { adjustments: _a, adjustments_last_window: _b, ...activity } = base.operational_metrics.stock_activity;
    page({ operational_metrics: { ...base.operational_metrics, stock_activity: activity } });

    expect(within(await section("In the store")).queryByText("Adjustments")).not.toBeInTheDocument();
    expect(screen.queryByText("Lifetime Revenue")).not.toBeInTheDocument();
    expect(screen.queryByText("Business Metrics")).not.toBeInTheDocument();
  });
});
