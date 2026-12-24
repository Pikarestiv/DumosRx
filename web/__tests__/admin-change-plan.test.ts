import { describe, it, expect } from "vitest";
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
