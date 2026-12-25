import type { SubscriptionConfig, TierFeatures, TierLimits } from "@/lib/types/admin";
import { PLAN_SLUGS, type PlanSlug } from "@/lib/constants/subscription-plans";
import { LANDING_PLAN_DEFAULTS } from "./plan-defaults";

export type BillingPeriod = "month" | "year";

export interface ReceiptLine {
  label: string;
  value: string;
  included: boolean;
}

export interface PlanReceipt {
  id: PlanSlug;
  name: string;
  priceMonthly: number;
  priceYearly: number;
  lines: ReceiptLine[];
}

export interface LandingPricing {
  trialDays: number;
  trialPlanName: string;
  receipts: PlanReceipt[];
}

const NAMES: Record<PlanSlug, string> = { free: "Free", starter: "Starter", pro: "Pro", enterprise: "Enterprise" };

type Features = Partial<TierFeatures>;

interface PlanTier {
  price_monthly?: number;
  price_yearly?: number;
  active?: boolean;
  limits?: Partial<TierLimits>;
  features?: Features;
}

export interface PlanSource {
  trial_days?: number;
  trial_plan?: string;
  storefront_entitlements?: SubscriptionConfig["storefront_entitlements"];
  tiers?: Partial<Record<PlanSlug, PlanTier>>;
}

const line = (label: string, value: string | null): ReceiptLine =>
  value === null ? { label, value: "None", included: false } : { label, value, included: true };

const count = (limit: number | undefined, fallback: string) =>
  limit === undefined ? fallback : limit === -1 ? "No limit" : String(limit);

const staffValue = (limit: number | undefined) => (limit === 1 ? "Owner only" : count(limit, "1"));

export function backupValue(cloudSync: boolean, intervalMinutes: number | undefined): string | null {
  if (!cloudSync) return null;
  const minutes = intervalMinutes ?? 0;
  if (minutes <= 0) return "15 minutes or less";
  if (minutes % 60 === 0) return minutes === 60 ? "Every hour" : `Every ${minutes / 60} hours`;
  return `Every ${minutes} minutes`;
}

function storeValue(config: PlanSource, plan: PlanSlug, features: Features): string | null {
  const entitlement = config.storefront_entitlements?.[plan];
  const enabled = entitlement?.storefront_enabled ?? Boolean(features.store_url);
  if (!enabled || !features.store_url) return null;
  const cap = entitlement ? entitlement.max_online_products : null;
  return cap === null ? "Full, takes cards" : `${cap} products`;
}

const phoneAppAllowed = (plan: PlanSlug, features: Features) =>
  features.mobile_app ?? features.mobile_access ?? (plan === "pro" || plan === "enterprise");

function toReceipt(config: PlanSource, plan: PlanSlug): PlanReceipt | null {
  const tier: PlanTier = config.tiers?.[plan] ?? {};
  if (tier.active === false) return null;
  const features = tier.features ?? {};
  const limits = tier.limits;
  return {
    id: plan,
    name: NAMES[plan],
    priceMonthly: Number(tier.price_monthly ?? 0),
    priceYearly: Number(tier.price_yearly ?? 0),
    lines: [
      line("Devices", count(limits?.stores, "1")),
      line("Staff accounts", staffValue(limits?.staff)),
      line("Online backup", backupValue(Boolean(features.cloud_sync), limits?.sync_interval)),
      line("Online store", storeValue(config, plan, features)),
      line("Phone app", phoneAppAllowed(plan, features) ? "Yes" : null),
      line("Prescriptions, expenses", features.prescriptions && features.expenses ? "Yes" : null),
    ],
  };
}

export function buildLandingPricing(config?: PlanSource | null): LandingPricing {
  const source = config?.tiers ? config : LANDING_PLAN_DEFAULTS;
  const trialPlan = (source.trial_plan ?? "pro") as PlanSlug;
  return {
    trialDays: source.trial_days ?? 14,
    trialPlanName: NAMES[trialPlan] ?? "Pro",
    receipts: PLAN_SLUGS.map((plan) => toReceipt(source, plan)).filter((receipt): receipt is PlanReceipt => receipt !== null),
  };
}

export const lowestPaidMonthly = (receipts: PlanReceipt[]): number | null => {
  const paid = receipts.map((receipt) => receipt.priceMonthly).filter((price) => price > 0);
  return paid.length > 0 ? Math.min(...paid) : null;
};

export function yearlySaving(receipts: PlanReceipt[]): string | null {
  const paid = receipts.filter((receipt) => receipt.priceMonthly > 0);
  const months = paid.map((receipt) => (receipt.priceMonthly * 12 - receipt.priceYearly) / receipt.priceMonthly);
  if (months.length > 0 && months.every((value) => Number.isInteger(value) && value > 0 && value === months[0])) {
    return months[0] === 1 ? "1 month free" : `${months[0]} months free`;
  }
  const percent = Math.floor(Math.max(0, ...months.map((value) => (value / 12) * 100)));
  return percent > 0 ? `save up to ${percent}%` : null;
}
