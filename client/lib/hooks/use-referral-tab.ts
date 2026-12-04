import { useReferralStats } from "@/lib/hooks/use-billing";
import type { CreditTransaction, ReferralPlanStatus, ReferredUser } from "@/lib/types/subscription-plans";

export type BadgeTone = "success" | "warning" | "muted";

type Badge = { label: string; tone: BadgeTone };

const PLAN_BADGES = new Map<ReferralPlanStatus, Badge>([
  ["paid", { label: "Paid", tone: "success" }],
  ["trial", { label: "On trial", tone: "warning" }],
  ["none", { label: "Not subscribed", tone: "muted" }],
]);

const SUBSCRIBED: Badge = { label: "Subscribed", tone: "success" };
const REGISTERED: Badge = { label: "Registered / Trial", tone: "warning" };

const LEDGER_LABELS = new Map<CreditTransaction["type"], string>([
  ["earned", "Credit"],
  ["admin_adjustment", "Adjustment"],
  ["spent", "Debit"],
]);

export const naira = (amount: number) => `₦${amount.toLocaleString()}`;

export function referralRow(referral: ReferredUser) {
  return {
    ...referral,
    badge:
      (referral.plan_status && PLAN_BADGES.get(referral.plan_status)) ||
      (referral.status === "active" ? SUBSCRIBED : REGISTERED),
    rewardLabel: referral.reward_earned === undefined ? null : naira(referral.reward_earned),
  };
}

export function ledgerRow(txn: CreditTransaction) {
  const isCredit = txn.type !== "spent";
  return {
    ...txn,
    isCredit,
    typeLabel: LEDGER_LABELS.get(txn.type) ?? "Adjustment",
    amountLabel: `${isCredit ? "+" : "-"}${naira(Number(txn.amount))}`,
    fromLabel: txn.referred_user_name ? `From ${txn.referred_user_name}` : null,
  };
}

export function useReferralTab() {
  const query = useReferralStats();
  const stats = query.data;
  const referrals = (stats?.referrals ?? []).map(referralRow);
  const total = stats?.referrals_total ?? referrals.length;
  const upline = stats?.referred_by;

  return {
    ...query,
    referredByLabel: upline ? `${upline.name}${upline.store_name ? ` (${upline.store_name})` : ""}` : null,
    referrals,
    truncationNote: total > referrals.length ? `Showing the newest ${referrals.length} of ${total} referrals.` : null,
    transactions: (stats?.transactions ?? []).map(ledgerRow),
  };
}
