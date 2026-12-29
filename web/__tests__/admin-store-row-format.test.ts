import { describe, expect, it } from "vitest";
import { formatStoreMoney, lastSyncLines, planLines, salesLines, stockLines } from "@/lib/admin/store-row-format";
import type { AdminStoreRowOperatingStatus, AdminStoreRowSubscription, AdminStoreSummary } from "@/lib/types/admin";

const NOW = new Date("2026-12-24T12:00:00Z");

const status = (over: Partial<AdminStoreRowOperatingStatus>): AdminStoreRowOperatingStatus => ({
  key: "selling",
  label: "Selling",
  display_label: "Selling",
  needs_rank: 5,
  contact_at: "2026-12-24T11:55:00Z",
  last_sale_at: "2026-12-24T11:50:00Z",
  stuck_changes: 0,
  computed_at: "2026-12-24T11:58:00Z",
  ...over,
});

const row = (over: Partial<AdminStoreSummary>): AdminStoreSummary =>
  ({ id: "s", name: "S", owner: "O", plan: "pro", status: "Active", date: "", ...over }) as AdminStoreSummary;

const sub = (over: Partial<AdminStoreRowSubscription>): AdminStoreRowSubscription => ({
  name: "pro",
  state: "active",
  is_trial: false,
  ends_at: "2027-01-17T10:00:00Z",
  overdue_days: null,
  ...over,
});

describe("last sync lines", () => {
  it("says minutes for the last hour, then the clock time today, yesterday, or the full date", () => {
    const primary = (contact_at: string) => lastSyncLines(row({ operating_status: status({ contact_at }) }), NOW).primary;
    expect(primary("2026-12-24T11:59:40Z")).toBe("Just now");
    expect(primary("2026-12-24T11:55:00Z")).toBe("5 min ago");
    expect(primary("2026-12-24T11:00:01Z")).toBe("59 min ago");
    expect(primary("2026-12-24T09:12:00Z")).toBe("09:12 today");
    expect(primary("2026-12-24T00:05:00Z")).toBe("00:05 today");
    expect(primary("2026-12-23T18:40:00Z")).toBe("Yesterday 18:40");
    expect(primary("2026-12-22T23:59:00Z")).toBe("22/12/2026 23:59");
  });

  it("carries the exact date and time for the tooltip", () => {
    expect(lastSyncLines(row({ operating_status: status({ contact_at: "2026-12-24T09:12:00Z" }) }), NOW).exact).toBe("24/12/2026 09:12");
    expect(lastSyncLines(row({ operating_status: status({ contact_at: null }) }), NOW).exact).toBeNull();
  });

  it("names the stuck changes on a failing sync in rose", () => {
    const lines = lastSyncLines(row({ operating_status: status({ key: "sync_failing", stuck_changes: 214 }) }), NOW);
    expect(lines.secondary).toEqual({ text: "214 changes stuck", tone: "danger" });
    expect(lastSyncLines(row({ operating_status: status({ key: "sync_failing", stuck_changes: 1 }) }), NOW).secondary?.text).toBe("1 change stuck");
    expect(lastSyncLines(row({ operating_status: status({ key: "sync_failing", stuck_changes: 0 }) }), NOW).secondary).toBeNull();
  });

  it("says since which weekday a quiet store last sold, or the date when older than a week", () => {
    expect(lastSyncLines(row({ operating_status: status({ key: "quiet", last_sale_at: "2026-12-18T15:00:00Z" }) }), NOW).secondary).toEqual({ text: "No sales since Friday", tone: "muted" });
    expect(lastSyncLines(row({ operating_status: status({ key: "quiet", last_sale_at: "2026-12-10T15:00:00Z" }) }), NOW).secondary?.text).toBe("No sales since 10/12/2026");
    expect(lastSyncLines(row({ operating_status: status({ key: "quiet", last_sale_at: null }) }), NOW).secondary?.text).toBe("No sales yet");
  });

  it("says how long an offline store has been away", () => {
    expect(lastSyncLines(row({ operating_status: status({ key: "offline", contact_at: "2026-12-23T08:00:00Z" }) }), NOW).secondary?.text).toBe("Offline for 28 hours");
    expect(lastSyncLines(row({ operating_status: status({ key: "offline", contact_at: "2026-12-20T12:00:00Z" }) }), NOW).secondary?.text).toBe("Offline for 4 days");
  });

  it("never fakes a time when the status was not worked out or the store never connected", () => {
    expect(lastSyncLines(row({ operating_status: null }), NOW)).toEqual({ primary: "Not checked yet", secondary: null, exact: null });
    expect(lastSyncLines(row({}), NOW)).toEqual({ primary: "Not checked yet", secondary: null, exact: null });
    expect(lastSyncLines(row({ operating_status: status({ contact_at: null, key: "setting_up" }) }), NOW).primary).toBe("Never");
  });
});

describe("plan lines", () => {
  it("shows the paid-to date as DD/MM/YYYY", () => {
    expect(planLines(row({ subscription: sub({}) }), NOW)).toEqual({ name: "Pro", detail: { text: "Paid to 17/01/2027", tone: "muted" } });
  });

  it("shows overdue days in rose", () => {
    expect(planLines(row({ subscription: sub({ name: "starter", state: "in_grace", ends_at: "2026-12-17T10:00:00Z", overdue_days: 7 }) }), NOW)).toEqual({
      name: "Starter",
      detail: { text: "7 days overdue", tone: "danger" },
    });
    expect(planLines(row({ subscription: sub({ state: "lapsed", overdue_days: 1 }) }), NOW).detail?.text).toBe("1 day overdue");
    expect(planLines(row({ subscription: sub({ state: "in_grace", ends_at: "2026-12-24T08:00:00Z", overdue_days: 0 }) }), NOW).detail).toEqual({ text: "Due today", tone: "danger" });
  });

  it("marks a trial ending within three days in amber and a later one muted", () => {
    expect(planLines(row({ subscription: sub({ state: "trialing", is_trial: true, ends_at: "2026-12-26T10:00:00Z" }) }), NOW)).toEqual({
      name: "Pro trial",
      detail: { text: "Ends 26/12/2026", tone: "warning" },
    });
    expect(planLines(row({ subscription: sub({ state: "trialing", is_trial: true, ends_at: "2027-01-04T10:00:00Z" }) }), NOW).detail).toEqual({ text: "Ends 04/01/2027", tone: "muted" });
  });

  it("says Ended for a plan or trial past its end even when the cached state has not caught up", () => {
    expect(planLines(row({ subscription: sub({ state: "trialing", is_trial: true, ends_at: "2026-12-23T10:00:00Z" }) }), NOW)).toEqual({
      name: "Pro trial",
      detail: { text: "Ended 23/12/2026", tone: "danger" },
    });
    expect(planLines(row({ subscription: sub({ state: "active", ends_at: "2026-12-24T11:00:00Z" }) }), NOW).detail).toEqual({ text: "Ended 24/12/2026", tone: "danger" });
  });

  it("never calls a lapsed trial overdue, because nothing was owed", () => {
    expect(planLines(row({ subscription: sub({ state: "lapsed", is_trial: true, ends_at: "2026-12-17T10:00:00Z", overdue_days: 7 }) }), NOW).detail).toEqual({
      text: "Ended 17/12/2026",
      tone: "danger",
    });
  });

  it("falls back to the plan name alone without a subscription object or end date", () => {
    expect(planLines(row({ plan: "enterprise" }), NOW)).toEqual({ name: "Enterprise", detail: null });
    expect(planLines(row({ subscription: sub({ name: "free", state: "none", ends_at: null }) }), NOW)).toEqual({ name: "Free", detail: null });
  });
});

describe("sales and stock lines", () => {
  it("shows the amount with the sales count and the stock with the product count", () => {
    const r = row({ sales_30d_amount: "₦3,214,500", sales_30d_count: 1248, stock_at_cost: "FCFA 9,480,000", products_count: 1412 });
    expect(salesLines(r)).toEqual({ amount: "₦3,214,500", detail: "1,248 sales" });
    expect(stockLines(r)).toEqual({ amount: "FCFA 9,480,000", detail: "1,412 products" });
    expect(salesLines(row({ sales_30d_amount: "₦10", sales_30d_count: 1 })).detail).toBe("1 sale");
  });

  it("says None yet for no sales and Not known yet when the figure is missing", () => {
    expect(salesLines(row({ sales_30d_amount: "₦0", sales_30d_count: 0 }))).toEqual({ amount: "None yet", detail: null });
    expect(salesLines(row({ sales_30d_amount: null, sales_30d_count: null }))).toEqual({ amount: "Not known yet", detail: null });
    expect(stockLines(row({ stock_at_cost: null, products_count: null }))).toEqual({ amount: "Not known yet", detail: null });
  });
});

describe("store money formatter", () => {
  it("mirrors the server: naira sign for NGN, the code otherwise, whole units rounded half up", () => {
    expect(formatStoreMoney(200000.5, "NGN")).toBe("₦200,001");
    expect(formatStoreMoney(200000.49, "ngn")).toBe("₦200,000");
    expect(formatStoreMoney(6318000.4, "XAF")).toBe("XAF 6,318,000");
    expect(formatStoreMoney(0, "GHS")).toBe("GHS 0");
    expect(formatStoreMoney(1500, "")).toBe("₦1,500");
    expect(formatStoreMoney(1500, null)).toBe("₦1,500");
  });
});
