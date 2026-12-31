import { describe, it, expect } from "vitest";
import { storeNeedsYou } from "@/lib/admin/store-needs-you";
import { detailStore } from "./helpers/admin-store-detail";
import type { AdminStoreOperatingStatus } from "@/lib/types/admin-store-detail";

const NOW = new Date("2026-12-24T12:00:00+00:00");

const status = (over: Partial<AdminStoreOperatingStatus>): AdminStoreOperatingStatus => ({
  key: "selling",
  label: "Selling",
  contact_at: "2026-12-24T11:00:00+00:00",
  last_sale_at: "2026-12-24T10:00:00+00:00",
  stuck_changes: 0,
  computed_at: "2026-12-24T11:30:00+00:00",
  ...over,
});

const keys = (store = detailStore()) => storeNeedsYou(store, NOW).map((item) => item.key);

describe("storeNeedsYou", () => {
  it("is empty for a selling store on a paid plan", () => {
    expect(storeNeedsYou(detailStore(), NOW)).toEqual([]);
  });

  it("is empty when an older server sends no operating status or plan", () => {
    expect(storeNeedsYou(detailStore({ operating_status: undefined, plan_summary: undefined }), NOW)).toEqual([]);
  });

  it("names how many changes are stuck, without a since time", () => {
    const [item] = storeNeedsYou(detailStore({ operating_status: status({ key: "sync_failing", label: "Sync failing", stuck_changes: 214 }) }), NOW);

    expect(item).toMatchObject({ key: "stuck", tone: "danger", title: "214 changes stuck" });
    expect(item.title).not.toMatch(/since/);
  });

  it("says one change, not one changes", () => {
    const [item] = storeNeedsYou(detailStore({ operating_status: status({ key: "sync_failing", stuck_changes: 1 }) }), NOW);
    expect(item.title).toBe("1 change stuck");
  });

  it("flags offline only after 24 hours without contact", () => {
    expect(keys(detailStore({ operating_status: status({ key: "offline", contact_at: "2026-12-23T13:00:00+00:00" }) }))).toEqual([]);

    const [item] = storeNeedsYou(detailStore({ operating_status: status({ key: "offline", contact_at: "2026-12-23T11:00:00+00:00" }) }), NOW);
    expect(item).toMatchObject({ key: "offline", title: "Offline for 25 hours" });
  });

  it("counts a long absence in days and treats never-seen devices as offline", () => {
    const [days] = storeNeedsYou(detailStore({ operating_status: status({ key: "offline", contact_at: "2026-12-14T12:00:00+00:00" }) }), NOW);
    expect(days.title).toBe("Offline for 10 days");

    const [never] = storeNeedsYou(detailStore({ operating_status: status({ key: "offline", contact_at: null }) }), NOW);
    expect(never.title).toBe("No device has connected yet");
  });

  it("warns about a trial ending within 3 days, and not one ending later", () => {
    const trial = (ends_at: string) => detailStore({ plan_summary: { name: "pro", state: "trialing", is_trial: true, ends_at } });

    expect(storeNeedsYou(trial("2026-12-26T12:00:00+00:00"), NOW)).toEqual([
      expect.objectContaining({ key: "trial", tone: "warning", title: "Trial ends in 2 days" }),
    ]);
    expect(keys(trial("2026-12-28T12:00:00+00:00"))).toEqual([]);
    expect(storeNeedsYou(trial("2026-12-24T18:00:00+00:00"), NOW)[0].title).toBe("Trial ends today");
  });

  it("flags a payment overdue for a plan in grace or lapsed", () => {
    const plan = (state: string) => detailStore({ plan_summary: { name: "pro", state, is_trial: false, ends_at: "2026-12-20T12:00:00+00:00" } });

    expect(storeNeedsYou(plan("in_grace"), NOW)[0]).toMatchObject({ key: "overdue", tone: "danger", title: "Payment overdue" });
    expect(keys(plan("lapsed"))).toEqual(["overdue"]);
  });

  it("puts Suspended first and keeps the reason", () => {
    const items = storeNeedsYou(
      detailStore({ status: "Suspended", suspension_reason: "Unpaid", operating_status: status({ key: "quiet", last_sale_at: null }) }),
      NOW,
    );

    expect(items.map((item) => item.key)).toEqual(["suspended", "quiet"]);
    expect(items[0].body).toContain("Unpaid");
  });

  it("says a suspended store's tills keep selling until they connect when no reason was given", () => {
    const [item] = storeNeedsYou(detailStore({ status: "Suspended", suspension_reason: null }), NOW);

    expect(item.body).toBe("The app is locked for everyone at this store once each device connects, until you unsuspend it.");
  });

  it("calls a lapsed trial an ended trial, never an overdue payment", () => {
    const [item] = storeNeedsYou(detailStore({ plan_summary: { name: "pro", state: "lapsed", is_trial: true, ends_at: "2026-12-20T12:00:00+00:00" } }), NOW);

    expect(item).toMatchObject({ key: "trial", tone: "warning", title: "Trial ended 20/12/2026" });
    expect(item.body).not.toMatch(/paid/i);
  });

  it("names the last sale for a quiet store, or no sales yet", () => {
    expect(storeNeedsYou(detailStore({ operating_status: status({ key: "quiet", last_sale_at: "2026-12-10T09:00:00+00:00" }) }), NOW)[0]).toMatchObject({
      key: "quiet",
      title: "No sales since 10/12/2026",
    });
    expect(storeNeedsYou(detailStore({ operating_status: status({ key: "quiet", last_sale_at: null }) }), NOW)[0].title).toBe("No sales yet");
  });
});
