import { ACCOUNT_MANAGER_ROUTE } from "@/lib/constants/settings-tabs";
import { pluralize } from "@/lib/utils";

const DAY_MS = 86_400_000;
export const PLAN_WARNING_DAYS = 7;
export const TRIAL_ATTENTION_DAYS = 3;

export interface PlanLicense {
  isValid: boolean;
  tier: string;
  isTrial?: boolean;
  expiryDate: string | null;
}

export interface PlanAttention {
  kind: "planExpired" | "planEnding";
  title: string;
  detail: string;
  action: string;
  href: string;
}

export function buildPlanAttention(input: {
  now: Date;
  license: PlanLicense | null | undefined;
  canManageBilling: boolean;
  setupShowsTrial: boolean;
}): PlanAttention | null {
  const { license } = input;
  if (!license || license.tier === "free") return null;
  const renew = input.canManageBilling
    ? { action: "Renew", href: "/settings/billing" }
    : { action: "Contact", href: ACCOUNT_MANAGER_ROUTE };

  if (!license.isValid) {
    return { kind: "planExpired", title: "Your subscription has expired", detail: "Renew to keep syncing your data.", ...renew };
  }

  const end = license.expiryDate ? new Date(license.expiryDate).getTime() : NaN;
  const left = end - input.now.getTime();
  if (!Number.isFinite(left) || left <= 0) return null;
  const days = Math.ceil(left / DAY_MS);
  const inDays = `${days} ${pluralize(days, "day")}`;

  if (!license.isTrial) {
    if (left >= PLAN_WARNING_DAYS * DAY_MS) return null;
    return { kind: "planEnding", title: `Your subscription ends in ${inDays}`, detail: "Renew to keep cloud access without a break.", ...renew };
  }
  if (input.setupShowsTrial || left > TRIAL_ATTENTION_DAYS * DAY_MS) return null;
  return {
    kind: "planEnding",
    title: `Your trial ends in ${inDays}`,
    detail: "Choose a plan to keep syncing and selling without a break.",
    ...(input.canManageBilling ? { action: "Choose plan", href: "/settings/billing" } : renew),
  };
}
