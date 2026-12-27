import type { StorefrontEntitlements } from "./storefront-settings";

// A single subscription tier's config:
// Rationale: docs/CLIENT_LIB_COMMENTS.md#types-subscription-plans-ts-L1
export interface SubscriptionPlanTier {
  name?: string;
  features?: Record<string, boolean | undefined>;
  limits?: Record<string, number | undefined>;
  price_monthly?: number;
  price_yearly?: number;
}

/** The `subscription_plans` system config blob: fetched from the server
 * (with a local SQLite cache) and consumed by useFeatureGate(). */
export interface SubscriptionPlansConfig {
  tiers?: Record<string, SubscriptionPlanTier | undefined>;
  /** Computed by the server on read, never stored; absent from servers older than the storefront plan split. */
  storefront_entitlements?: Record<string, StorefrontEntitlements | undefined>;
}

export interface SubscriptionStatus {
  status: "active" | "inactive" | string;
  plan?: string;
  days_remaining?: number;
  is_trial?: boolean;
  expires_at?: string;
  limits?: { sync_interval?: number; staff?: number };
  features?: { daily_summary_email?: boolean };
  scheduled?: { plan: string; starts_at: string; expires_at: string } | null;
}

export interface AppliedCoupon {
  code: string;
  type: string;
  value: number;
  target_plan: string | null;
  target_interval: string | null;
}

export interface PaymentPayload {
  amount: number;
  plan_name: string;
  coupon_code?: string;
  interval?: "monthly" | "yearly";
  use_credits?: boolean;
}

export interface PaymentResponse {
  success: boolean;
  message?: string;
  payment_url?: string;
}

export interface CouponValidationResponse {
  valid: boolean;
  message?: string;
  coupon: AppliedCoupon;
}

export interface ReferredUser {
  id: string;
  name: string;
  store_name: string;
  created_at: string;
  status: "active" | "pending";
  plan_status?: ReferralPlanStatus;
  reward_earned?: number;
}

export type ReferralPlanStatus = "paid" | "trial" | "none";

export interface CreditTransaction {
  id: string;
  type: "earned" | "spent" | "admin_adjustment";
  amount: string;
  description: string;
  created_at: string;
  referred_user_id?: string | null;
  referred_user_name?: string | null;
}

export interface ReferralUpline {
  name: string;
  store_name: string | null;
}

export interface ReferralStats {
  referral_code?: string;
  referral_credits?: number;
  referred_by?: ReferralUpline | null;
  referrals_total?: number;
  referrals: ReferredUser[];
  transactions: CreditTransaction[];
}

export interface BillingTransaction {
  id: string;
  date: string;
  created_at?: string;
  desc: string;
  amount: string | number;
  rebate?: string | null;
  rebate_reason?: string | null;
  status: "Success" | "Pending" | "Failed" | string;
  receipt_url?: string;
}
