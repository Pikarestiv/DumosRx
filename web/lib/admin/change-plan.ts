import { formatStoreMoney, titleCase } from "@/lib/admin/store-row-format";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AdminStoreRowSubscription, SubscriptionConfig } from "@/lib/types/admin";

export const PAID_PLANS = ["starter", "pro", "enterprise"] as const;
export type PaidPlan = (typeof PAID_PLANS)[number];
export type PlanDuration = "monthly" | "yearly" | "trial";

export const PAYMENT_METHODS = [
  { value: "transfer", label: "Transfer" },
  { value: "cash", label: "Cash" },
  { value: "card_pos", label: "Card (POS)" },
  { value: "mobile_money", label: "Mobile money" },
  { value: "other", label: "Other" },
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];

const TRIAL_DAYS = new Map<string, number>([
  ["1 day", 1], ["3 days", 3], ["7 days", 7], ["14 days", 14], ["21 days", 21],
  ["30 days", 30], ["1 month", 30], ["3 months", 90], ["6 months", 180], ["1 year", 365],
]);

const LIVE_STATES = new Set(["active", "trialing", "in_grace"]);

export const isPaidPlan = (value: string | null | undefined): value is PaidPlan =>
  PAID_PLANS.some((plan) => plan === value);

export const showDate = (value: Date | string | null | undefined) => formatDateSafe(value, "dd/MM/yyyy", "");

const DAY_MS = 86_400_000;

function addUtcMonths(date: Date, months: number): Date {
  const target = new Date(date);
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return target;
}

export function paidTo(subscription: AdminStoreRowSubscription | undefined, now: Date): Date | null {
  if (!subscription) return null;
  const end = subscription.paid_to !== undefined
    ? subscription.paid_to
    : !subscription.is_trial && subscription.state === "active" ? subscription.ends_at : null;
  if (!end) return null;
  const date = new Date(end);
  return date > now ? date : null;
}

export function liveEnd(subscription: AdminStoreRowSubscription | undefined, now: Date): Date | null {
  if (!subscription?.ends_at || !LIVE_STATES.has(subscription.state)) return null;
  const date = new Date(subscription.ends_at);
  return date > now ? date : null;
}

export function currentPlan(subscription: AdminStoreRowSubscription | undefined): PaidPlan | null {
  return subscription && LIVE_STATES.has(subscription.state) && isPaidPlan(subscription.name) ? subscription.name : null;
}

export function trialEnd(trialLength: string, now: Date): Date {
  return new Date(now.getTime() + (TRIAL_DAYS.get(trialLength) ?? 14) * DAY_MS);
}

export function paidEnd(paidToDate: Date | null, duration: "monthly" | "yearly", now: Date): Date {
  const from = paidToDate ?? now;
  return addUtcMonths(from, duration === "yearly" ? 12 : 1);
}

export function planPrice(config: Partial<SubscriptionConfig> | undefined, plan: PaidPlan, duration: "monthly" | "yearly"): number | null {
  const tier = config?.tiers?.[plan];
  const price = duration === "yearly" ? tier?.price_yearly : tier?.price_monthly;
  return typeof price === "number" && price > 0 ? price : null;
}

export function planBlurb(config: Partial<SubscriptionConfig> | undefined, plan: PaidPlan): string {
  const entitlements = config?.storefront_entitlements;
  const own = entitlements?.[plan];
  if (!own?.storefront_enabled) return "";
  if (own.max_online_products !== null && own.max_online_products !== undefined) return `${own.max_online_products} products online`;
  const card = own.checkout_paystack || own.checkout_flutterwave;
  const widest = Math.max(...PAID_PLANS.map((each) => entitlements?.[each]?.allowed_presets?.length ?? 0));
  const everyStyle = widest > 0 && (own.allowed_presets?.length ?? 0) === widest;
  if (everyStyle) return card ? "Every storefront style and card checkout" : "Every storefront style";
  return card ? "Unlimited products online and card checkout" : "Unlimited products online";
}

export function currentLine(storeName: string, subscription: AdminStoreRowSubscription | undefined): string {
  const plan = titleCase(subscription?.name ?? "");
  const ends = showDate(subscription?.ends_at);
  switch (subscription?.state ?? "none") {
    case "active":
      return `${storeName} is on ${plan}, paid to ${ends}.`;
    case "trialing":
      return `${storeName} is on a ${plan} free trial to ${ends}.`;
    case "in_grace":
    case "lapsed":
      return `${storeName}'s ${plan} plan ended on ${ends}.`;
    default:
      return `${storeName} has no plan.`;
  }
}

export interface PlanChoice {
  plan: PaidPlan;
  duration: PlanDuration;
  trialLength: string;
  amount: number | null;
  currency: string | null | undefined;
  start?: "now" | "after_current";
}

export interface PlanOutcome {
  starts: Date;
  ends: Date;
  summary: string;
  confirmLabel: string;
  blockedReason: string | null;
}

export function planOutcome(choice: PlanChoice, subscription: AdminStoreRowSubscription | undefined, now: Date): PlanOutcome {
  const name = titleCase(choice.plan);
  const paid = paidTo(subscription, now);
  const current = currentPlan(subscription);

  if (choice.duration === "trial") {
    const ends = trialEnd(choice.trialLength, now);
    const tooShort = paid !== null && paid > ends;
    const running = liveEnd(subscription, now);
    const underTrial = !tooShort && subscription?.state === "trialing" && running !== null && running > ends;
    return {
      starts: now,
      ends,
      summary: paid && !tooShort
        ? `The ${name} trial will run to ${showDate(ends)}. Their paid plan ends today.`
        : `The ${name} trial will run to ${showDate(ends)}.`,
      confirmLabel: `Start ${choice.trialLength.replace(/s$/, "").replace(" ", "-")} trial`,
      blockedReason: tooShort
        ? `They have paid to ${showDate(paid)}, so a trial that ends sooner would cut that short.`
        : underTrial
          ? `Their free trial runs to ${showDate(running)}, so a shorter trial can't replace it.`
          : null,
    };
  }

  const amount = choice.amount === null ? "payment" : formatStoreMoney(choice.amount, choice.currency);
  const queueFrom = choice.start === "after_current" ? liveEnd(subscription, now) : null;
  if (queueFrom) {
    const queuedEnd = addUtcMonths(queueFrom, choice.duration === "yearly" ? 12 : 1);
    return {
      starts: queueFrom,
      ends: queuedEnd,
      summary: `Their current ${subscription?.state === "trialing" ? "free trial" : "plan"} keeps running to ${showDate(queueFrom)}, then ${name} runs to ${showDate(queuedEnd)}.`,
      confirmLabel: `Record ${amount} and schedule ${name}`,
      blockedReason: null,
    };
  }

  const ends = paidEnd(paid, choice.duration, now);
  const switching = paid !== null && current !== choice.plan;
  const extending = paid !== null && !switching;
  const summary = extending
    ? `${name} will run to ${showDate(ends)}. The time they already paid for is kept.`
    : switching
      ? `${name} starts today and runs to ${showDate(ends)}. The days left on ${titleCase(current ?? subscription?.name ?? "")} carry over.`
      : subscription?.state === "trialing"
        ? `${name} will run to ${showDate(ends)}. Their free trial ends today.`
        : `${name} will run to ${showDate(ends)}.`;

  return {
    starts: now,
    ends,
    summary,
    confirmLabel: extending ? `Record ${amount} and extend` : `Record ${amount} and start ${name}`,
    blockedReason: null,
  };
}
