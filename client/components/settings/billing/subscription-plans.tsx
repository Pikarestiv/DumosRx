"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { SegmentedControl } from "@/components/settings/shared/settings-controls";
import { WRAP_ROW, WRAP_ROW_TEXT } from "@/components/settings/shared/settings-card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { useSystemConfigStore } from "@/lib/store/system-config-store";
import {
  useSubscriptionStatus,
  usePayMutation,
  useValidateCouponMutation,
  useReferralStats,
} from "@/lib/hooks/use-billing";
import { queryKeys } from "@/lib/query-keys";
import { getSubscriptionPlans } from "@/lib/constants/subscription-plans-catalog";
import {
  getDiscountedPrice,
  isDiscounted,
  getChargeAmount,
  isCurrentPlan,
  isCurrentPlanHigherWeight,
} from "@/lib/utils/billing-pricing";
import { SubscriptionPlanCard } from "./subscription-plan-card";
import { CouponInput } from "./coupon-input";
import { SubscriptionStatusAlert } from "./subscription-status-alert";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { AppliedCoupon } from "@/lib/types/subscription-plans";

function formatPrice(price: number) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: 0,
  }).format(price);
}

export function SubscriptionPlans() {
  const [billingPeriod, setBillingPeriod] = useState<"monthly" | "yearly">(
    "monthly",
  );
  const [couponCode, setCouponCode] = useState("");
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(
    null,
  );
  const [loading, setLoading] = useState<string | null>(null);
  const [paymentTabOpen, setPaymentTabOpen] = useState(false);
  const [downgradePlan, setDowngradePlan] = useState<{
    id: string;
    amount: number;
    name: string;
  } | null>(null);

  const queryClient = useQueryClient();
  const { subscriptionPlans } = useSystemConfigStore();
  const {
    data: subStatus,
    isLoading: isStatusLoading,
    isError: isStatusError,
  } = useSubscriptionStatus();
  const { data: referralStats, isError: isReferralError } = useReferralStats();
  const pay = usePayMutation();
  const validateCoupon = useValidateCouponMutation();

  const userCredits = referralStats?.referral_credits || 0;
  const isYearly = billingPeriod === "yearly";
  const plans = getSubscriptionPlans(subscriptionPlans, isYearly, formatPrice);
  const currentCatalogPlan = plans.find(
    (plan) => isCurrentPlan(subStatus?.plan, plan.id) && plan.numericPrice > 0,
  );
  const isTrial = subStatus?.status === "active" && subStatus.is_trial === true;
  const daysRemaining = Number(subStatus?.days_remaining ?? 0);
  const canRenewCurrent =
    subStatus?.status === "inactive" ||
    isTrial ||
    (subStatus?.status === "active" && daysRemaining < 7);

  // The payment gateway opens in a new tab/window (see handleSubscribe), so the user returns to this tab after paying withou…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-settings-billing-subscription-plans-tsx-L42
  useEffect(() => {
    const refreshStatus = () => {
      if (document.visibilityState === "visible") {
        void queryClient.invalidateQueries(queryKeys.billing.status());
        setPaymentTabOpen(false);
      }
    };

    document.addEventListener("visibilitychange", refreshStatus);
    window.addEventListener("focus", refreshStatus);

    return () => {
      document.removeEventListener("visibilitychange", refreshStatus);
      window.removeEventListener("focus", refreshStatus);
    };
  }, [queryClient]);

  const handleValidateCoupon = async () => {
    if (!couponCode) return;
    setValidatingCoupon(true);
    try {
      const response = await validateCoupon.mutateAsync({
        code: couponCode,
        interval: billingPeriod,
      });
      if (response.valid) {
        setAppliedCoupon(response.coupon);
        toast.success(
          `Coupon applied: ${response.coupon.type === "discount_percent" ? response.coupon.value + "% off" : "₦" + response.coupon.value.toLocaleString() + " off"}`,
        );
      } else {
        toast.error(response.message || "Invalid coupon code");
        setAppliedCoupon(null);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to validate coupon",
      );
      setAppliedCoupon(null);
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleSubscribe = async (
    planId: string,
    baseAmount: number,
    planName: string,
  ) => {
    setLoading(planId);
    try {
      const response = await pay.mutateAsync({
        // Only the coupon discount reduces the amount sent client-side.
        // Referral credits are applied server-side via `use_credits` --
        // subtracting them here too would double-count them.
        amount: getChargeAmount(baseAmount, appliedCoupon),
        plan_name: planName,
        coupon_code: appliedCoupon?.code,
        interval: billingPeriod,
        use_credits: userCredits > 0,
      });

      if (response.success) {
        if (response.payment_url) {
          // Never replace the app's own window location with an external
          // payment gateway: the Tauri desktop shell runs with no window
          // chrome (decorations: false), so doing so would strand the user
          // with no way back into the app.
          window.open(response.payment_url, "_blank");
          setPaymentTabOpen(true);
        } else {
          toast.success("Subscription activated successfully!");
        }
      } else {
        toast.error(response.message || "Failed to initiate payment");
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Payment service unavailable",
      );
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="space-y-6">
      {isStatusError && (
        <p className="text-center text-sm text-destructive">
          Failed to load subscription status — check your connection.
        </p>
      )}
      {isReferralError && (
        <p className="text-center text-sm text-destructive">
          Failed to load referral credits — check your connection.
        </p>
      )}

      <SubscriptionStatusAlert
        subStatus={subStatus}
        subscribeDisabled={
          loading !== null || paymentTabOpen || !currentCatalogPlan
        }
        onSubscribe={
          currentCatalogPlan
            ? () =>
                void handleSubscribe(
                  currentCatalogPlan.id,
                  currentCatalogPlan.numericPrice,
                  currentCatalogPlan.name,
                )
            : undefined
        }
      />

      <div className={WRAP_ROW}>
        <h2 className={`${WRAP_ROW_TEXT} text-lg font-semibold`}>Compare plans</h2>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <CouponInput
            couponCode={couponCode}
            setCouponCode={setCouponCode}
            appliedCoupon={appliedCoupon}
            setAppliedCoupon={setAppliedCoupon}
            validatingCoupon={validatingCoupon}
            handleValidateCoupon={() => void handleValidateCoupon()}
          />
          <SegmentedControl
            ariaLabel="Billing period"
            value={billingPeriod}
            onChange={setBillingPeriod}
            options={[
              { value: "monthly", label: "Monthly" },
              { value: "yearly", label: "Yearly" },
            ]}
          />
        </div>
      </div>

      {userCredits > 0 && (
        <div className="max-w-md mx-auto bg-primary/5 p-4 rounded-lg flex items-center justify-between border border-primary/20">
          <span className="text-sm font-semibold">
            Referral Credits Available
          </span>
          <Badge variant="secondary">₦{userCredits.toLocaleString()}</Badge>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.map((plan) => (
          <SubscriptionPlanCard
            key={plan.id}
            plan={plan}
            isDiscounted={isDiscounted(
              plan.numericPrice,
              appliedCoupon,
              userCredits,
            )}
            discountedPrice={getDiscountedPrice(
              plan.numericPrice,
              appliedCoupon,
              userCredits,
            )}
            formatPrice={formatPrice}
            currentPlanName={subStatus?.plan}
            isTrial={isTrial}
            canRenewCurrent={canRenewCurrent}
            isStatusLoading={isStatusLoading}
            onSubscribe={(planId, amount, planName) =>
              void handleSubscribe(planId, amount, planName)
            }
            onDowngradeRequest={setDowngradePlan}
            isCurrentPlanHigherWeight={(planId) =>
              isCurrentPlanHigherWeight(planId, subStatus?.plan)
            }
            loading={loading}
            paymentTabOpen={paymentTabOpen}
          />
        ))}
      </div>

      <ConfirmDialog
        open={downgradePlan !== null}
        onOpenChange={(open) => !open && setDowngradePlan(null)}
        title={`Switch to ${downgradePlan?.name ?? "this plan"}?`}
        description={`Features that aren't part of the ${downgradePlan?.name} plan stop working as soon as you switch.`}
        confirmLabel={`Switch to ${downgradePlan?.name ?? "this plan"}`}
        onConfirm={() => {
          if (downgradePlan)
            void handleSubscribe(
              downgradePlan.id,
              downgradePlan.amount,
              downgradePlan.name,
            );
        }}
      />
    </div>
  );
}
