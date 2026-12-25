import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { backupValue, buildLandingPricing, lowestPaidMonthly, type PlanSource } from "@/lib/landing/plan-receipts";

const seed = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../laravel-server/database/seeders/data/subscription_plans.json"), "utf8"),
) as PlanSource;
const entitlementsPhp = readFileSync(path.resolve(__dirname, "../../laravel-server/config/storefront_entitlements.php"), "utf8");

const values = (pricing: ReturnType<typeof buildLandingPricing>) =>
  Object.fromEntries(pricing.receipts.map((receipt) => [receipt.id, receipt.lines.map((line) => line.value)]));

describe("landing page plan receipts", () => {
  it("renders the build-time receipts with no config, six lines in the same order on every plan", () => {
    const pricing = buildLandingPricing(undefined);
    expect(pricing.receipts.map((receipt) => receipt.name)).toEqual(["Free", "Starter", "Pro", "Enterprise"]);
    for (const receipt of pricing.receipts) {
      expect(receipt.lines.map((line) => line.label)).toEqual([
        "Devices",
        "Staff accounts",
        "Online backup",
        "Online store",
        "Phone app",
        "Prescriptions, expenses",
      ]);
    }
    expect(values(pricing)).toEqual({
      free: ["1", "Owner only", "None", "None", "None", "None"],
      starter: ["1", "3", "Every 3 hours", "None", "None", "Yes"],
      pro: ["3", "10", "Every 30 minutes", "300 products", "Yes", "Yes"],
      enterprise: ["No limit", "No limit", "15 minutes or less", "Full, takes cards", "Yes", "Yes"],
    });
    expect(pricing.receipts.map((receipt) => [receipt.priceMonthly, receipt.priceYearly])).toEqual([
      [0, 0],
      [3000, 30000],
      [8000, 80000],
      [15000, 150000],
    ]);
    expect(pricing.trialPlanName).toBe("Pro");
    expect(pricing.trialDays).toBe(14);
  });

  it("matches the server's seeded plan config, so the first HTML says what the code does", () => {
    const fromSeed = buildLandingPricing(seed);
    const fromDefaults = buildLandingPricing(undefined);
    const withoutStore = (pricing: ReturnType<typeof buildLandingPricing>) =>
      pricing.receipts.map((receipt) => ({ ...receipt, lines: receipt.lines.filter((line) => line.label !== "Online store") }));
    expect(withoutStore(fromSeed)).toEqual(withoutStore(fromDefaults));
    expect(entitlementsPhp).toMatch(/'starter' => \[[\s\S]*?'max_online_products' => 50/);
    expect(entitlementsPhp).toMatch(/'pro' => \[[\s\S]*?'max_online_products' => 300/);
  });

  it("follows the live config when it differs from the build-time prices and limits", () => {
    const pricing = buildLandingPricing({
      trial_days: 7,
      trial_plan: "enterprise",
      storefront_entitlements: { starter: { storefront_enabled: true, max_online_products: 50 } },
      tiers: {
        free: { price_monthly: 0, limits: { stores: 1, staff: 1 }, features: {} },
        starter: {
          price_monthly: 3500,
          price_yearly: 35000,
          limits: { stores: 2, staff: 5, sync_interval: 60 },
          features: { cloud_sync: true, store_url: true, prescriptions: true, expenses: false },
        },
        pro: { active: false },
      },
    });
    const starter = pricing.receipts.find((receipt) => receipt.id === "starter");
    expect(starter?.priceMonthly).toBe(3500);
    expect(starter?.lines.map((line) => line.value)).toEqual(["2", "5", "Every hour", "50 products", "None", "None"]);
    expect(pricing.receipts.map((receipt) => receipt.id)).not.toContain("pro");
    expect(pricing.trialPlanName).toBe("Enterprise");
    expect(pricing.trialDays).toBe(7);
  });

  it("hides a store the plan config turns off even when the entitlement map offers one", () => {
    const pricing = buildLandingPricing({
      storefront_entitlements: { pro: { storefront_enabled: true, max_online_products: 300 } },
      tiers: { pro: { features: { store_url: false } } },
    });
    expect(pricing.receipts.find((receipt) => receipt.id === "pro")?.lines[3]).toEqual({ label: "Online store", value: "None", included: false });
  });

  it("words backup intervals the way a shop owner reads them", () => {
    expect(backupValue(false, 15)).toBeNull();
    expect(backupValue(true, undefined)).toBe("15 minutes or less");
    expect(backupValue(true, 0)).toBe("15 minutes or less");
    expect(backupValue(true, 15)).toBe("Every 15 minutes");
    expect(backupValue(true, 90)).toBe("Every 90 minutes");
    expect(backupValue(true, 360)).toBe("Every 6 hours");
  });

  it("quotes the cheapest paid plan for the 'from' line, or nothing when no paid plan is active", () => {
    expect(lowestPaidMonthly(buildLandingPricing(undefined).receipts)).toBe(3000);
    const freeOnly = buildLandingPricing(undefined).receipts.filter((receipt) => receipt.id === "free");
    expect(lowestPaidMonthly(freeOnly)).toBeNull();
  });
});
