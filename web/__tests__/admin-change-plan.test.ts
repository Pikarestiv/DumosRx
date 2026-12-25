import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { planBlurb, planOutcome, planPrice } from "@/lib/admin/change-plan";
import type { AdminStoreRowSubscription, SubscriptionConfig } from "@/lib/types/admin";

const now = new Date("2026-12-24T12:00:00Z");
const sub = (over: Partial<AdminStoreRowSubscription>): AdminStoreRowSubscription => ({
  name: "pro", state: "active", is_trial: false, ends_at: "2027-01-17T10:00:00Z", overdue_days: null, ...over,
});
const choice = { plan: "pro" as const, duration: "monthly" as const, trialLength: "14 days", amount: 9000, currency: "NGN" };

describe("planOutcome matches what the server records", () => {
  it("keeps a month-end paid-to date inside the next month, as the server's addMonthNoOverflow does", () => {
    const outcome = planOutcome(choice, sub({ ends_at: "2027-01-31T10:00:00Z" }), now);
    expect(outcome.ends.toISOString()).toBe("2027-02-28T10:00:00.000Z");
    expect(outcome.confirmLabel).toBe("Record ₦9,000 and extend");
  });

  it("starts today and ends the trial when a trialing owner pays for the same plan", () => {
    const outcome = planOutcome(choice, sub({ state: "trialing", is_trial: true, ends_at: "2027-02-10T10:00:00Z" }), now);
    expect(outcome.starts).toEqual(now);
    expect(outcome.ends.toISOString()).toBe("2027-01-24T12:00:00.000Z");
    expect(outcome.summary).toBe("Pro will run to 24/01/2027. Their free trial ends today.");
    expect(outcome.confirmLabel).toBe("Record ₦9,000 and start Pro");
  });

  it("runs an overdue plan from today without claiming kept days", () => {
    const outcome = planOutcome(choice, sub({ state: "in_grace", ends_at: "2026-12-23T10:00:00Z", overdue_days: 1 }), now);
    expect(outcome.summary).toBe("Pro will run to 24/01/2027.");
    expect(outcome.confirmLabel).toBe("Record ₦9,000 and start Pro");
  });

  it("says payment instead of an amount until one is known", () => {
    expect(planOutcome({ ...choice, amount: null, currency: "XAF" }, sub({}), now).confirmLabel).toBe("Record payment and extend");
  });

  it("names the trial length in the button and lets a trial follow a shorter paid plan", () => {
    const outcome = planOutcome({ ...choice, duration: "trial", trialLength: "1 month" }, sub({ ends_at: "2027-01-01T10:00:00Z" }), now);
    expect(outcome.confirmLabel).toBe("Start 1-month trial");
    expect(outcome.blockedReason).toBeNull();
    expect(outcome.summary).toBe("The Pro trial will run to 23/01/2027. Their paid plan ends today.");
  });
});

describe("plan settings", () => {
  const config = {
    tiers: { starter: { price_monthly: 3000, price_yearly: 0 } },
    storefront_entitlements: { starter: { storefront_enabled: false, max_online_products: 50 } },
  } as unknown as SubscriptionConfig;

  it("hides the products line when Starter's online store is off and treats a zero price as unset", () => {
    expect(planBlurb(config, "starter")).toBe("");
    expect(planPrice(config, "starter", "monthly")).toBe(3000);
    expect(planPrice(config, "starter", "yearly")).toBeNull();
    expect(planPrice(undefined, "pro", "monthly")).toBeNull();
  });
});

describe("in a browser east of UTC", () => {
  beforeAll(() => {
    process.env.TZ = "Africa/Lagos";
  });
  afterAll(() => {
    process.env.TZ = "UTC";
  });

  it("adds the month in UTC like the server, so a late-evening paid-to date does not lose a day", () => {
    const outcome = planOutcome(choice, sub({ ends_at: "2027-01-30T23:30:00Z" }), now);
    expect(outcome.ends.toISOString()).toBe("2027-02-28T23:30:00.000Z");
  });

  it("clamps a leap day the way addYearNoOverflow does", () => {
    const outcome = planOutcome({ ...choice, duration: "yearly" }, sub({ ends_at: "2028-02-29T10:00:00Z" }), new Date("2028-01-10T12:00:00Z"));
    expect(outcome.ends.toISOString()).toBe("2029-02-28T10:00:00.000Z");
  });
});

describe("the paid-to date the server sends", () => {
  it("wins over the row's subscription end, because the server extends from it", () => {
    const outcome = planOutcome(choice, sub({ paid_to: "2027-03-01T09:00:00Z" }), now);
    expect(outcome.ends.toISOString()).toBe("2027-04-01T09:00:00.000Z");
  });

  it("blocks a trial that would end before a running free trial, as the server refuses it", () => {
    const outcome = planOutcome({ ...choice, duration: "trial" }, sub({ state: "trialing", is_trial: true, ends_at: "2027-01-20T10:00:00Z" }), now);
    expect(outcome.blockedReason).toBe("Their free trial runs to 20/01/2027, so a shorter trial can't replace it.");
  });

  it("always starts on the day it is recorded, as the server writes it", () => {
    expect(planOutcome(choice, sub({}), now).starts).toEqual(now);
  });
});

