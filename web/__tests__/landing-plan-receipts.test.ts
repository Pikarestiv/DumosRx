import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { LANDING_PLAN_DEFAULTS } from "@/lib/landing/plan-defaults";
import { backupValue, buildLandingPricing, lowestPaidMonthly, yearlySaving, type PlanReceipt, type PlanSource } from "@/lib/landing/plan-receipts";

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

describe("yearly saving wording", () => {
  const paid = (priceMonthly: number, priceYearly: number) => ({ id: "pro", name: "Pro", priceMonthly, priceYearly, lines: [] }) as PlanReceipt;
  const free = { id: "free", name: "Free", priceMonthly: 0, priceYearly: 0, lines: [] } as PlanReceipt;

  it("says 2 months free for the build-time prices, where a year costs ten months", () => {
    expect(yearlySaving(buildLandingPricing(undefined).receipts)).toBe("2 months free");
  });

  it("names whole months only when every paid plan saves the same number of months", () => {
    expect(yearlySaving([free, paid(5000, 55000), paid(10000, 110000)])).toBe("1 month free");
    expect(yearlySaving([paid(5000, 45000)])).toBe("3 months free");
  });

  it("falls back to the largest real saving when the plans save different amounts", () => {
    expect(yearlySaving([paid(3000, 30000), paid(8000, 90000)])).toBe("save up to 16%");
    expect(yearlySaving([paid(3000, 35000)])).toBe("save up to 2%");
  });

  it("claims no saving when a year costs twelve months or more, or nothing is paid", () => {
    expect(yearlySaving([paid(3000, 36000)])).toBeNull();
    expect(yearlySaving([paid(3000, 40000)])).toBeNull();
    expect(yearlySaving([free])).toBeNull();
    expect(yearlySaving([])).toBeNull();
  });
});

describe("landing page metadata", () => {
  it("states the build-time trial length in the description", async () => {
    vi.resetModules();
    vi.doMock("next/font/local", () => ({ default: () => ({ variable: "" }) }));
    vi.doMock("@/lib/landing/plan-defaults", () => ({ LANDING_PLAN_DEFAULTS: { ...LANDING_PLAN_DEFAULTS, trial_days: 21 } }));
    const { metadata } = await import("@/app/page");
    expect(metadata.description).toMatch(/ 21 days free\.$/);
    vi.doUnmock("@/lib/landing/plan-defaults");
    vi.doUnmock("next/font/local");
  });
});
