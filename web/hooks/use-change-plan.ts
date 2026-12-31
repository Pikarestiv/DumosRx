"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { useSystemConfig } from "@/lib/api/hooks";
import { useActivatePlanMutation, useGrantTrialMutation } from "@/lib/api/admin-hooks-store-lifecycle";
import { useReferralRewardPreview } from "@/lib/api/admin-hooks-referrals";
import { checkRebate } from "@/components/admin/activate-plan-rebate-fields";
import { useAdminStoreDetail } from "@/lib/api/admin-hooks-stores";
import {
  currentPlan,
  liveEnd,
  planOutcome,
  planPrice,
  type PaidPlan,
  type PaymentMethod,
  type PlanDuration,
} from "@/lib/admin/change-plan";
import { titleCase } from "@/lib/admin/store-row-format";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AdminStoreSummary, SubscriptionConfig } from "@/lib/types/admin";

const isNaira = (currency: string | null | undefined) => (currency ?? "NGN").trim().toUpperCase() === "NGN";

export function useChangePlan(store: AdminStoreSummary, canAwardReferral: boolean, onDone: () => void) {
  const config = useSystemConfig("subscription_plans");
  const plans = config.data as Partial<SubscriptionConfig> | undefined;
  const activate = useActivatePlanMutation();
  const trial = useGrantTrialMutation();
  const submitting = useRef(false);
  const detail = useAdminStoreDetail(store.id);
  const liveSummary = detail.data?.plan_summary;
  const subscription = liveSummary ? { ...liveSummary, overdue_days: null } : store.subscription;

  const [plan, setPlan] = useState<PaidPlan>(currentPlan(store.subscription) ?? "pro");
  const [duration, setDuration] = useState<PlanDuration>("monthly");
  const [trialLength, setTrialLength] = useState("14 days");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("transfer");
  const [reference, setReference] = useState("");
  const [typedAmount, setTypedAmount] = useState("");
  const [awardReferral, setAwardReferral] = useState(false);
  const [start, setStart] = useState<"now" | "after_current">("now");
  const [rebate, setRebate] = useState("");
  const [rebateReason, setRebateReason] = useState("");

  const askAmount = !isNaira(store.currency);
  const referralShown = canAwardReferral && duration !== "trial";
  const referral = useReferralRewardPreview(referralShown ? { kind: "stores", id: store.id } : null);

  const typed = Number(typedAmount);
  const amount =
    duration === "trial"
      ? null
      : askAmount
        ? typedAmount.trim() !== "" && Number.isFinite(typed) && typed > 0 ? typed : null
        : planPrice(plans, plan, duration);

  const now = new Date();
  const canQueue = duration !== "trial" && liveEnd(subscription, now) !== null;
  const queued = detail.data?.subscription?.scheduled ?? null;
  const queuedNote = queued
    ? `${titleCase(queued.plan)} is already queued from ${formatDateSafe(queued.start_date, "dd/MM/yyyy", "")}. Only one plan can wait at a time.`
    : null;
  const effectiveStart = canQueue && !queued ? start : "now";
  const rebateCheck = checkRebate(rebate, rebateReason);
  const outcome = planOutcome({ plan, duration, trialLength, amount, currency: store.currency, start: effectiveStart }, subscription, now);
  const isPending = activate.isPending || trial.isPending;
  const canSubmit = !isPending && !detail.isFetching && outcome.blockedReason === null
    && (duration === "trial" || (amount !== null && rebateCheck.valid));

  const finish = (title: string) => ({
    onSuccess: () => {
      toast.success(title, { description: outcome.summary });
      onDone();
    },
    onError: (err: Error) => toast.error("Action Failed", { description: err.message || "The plan was not changed." }),
    onSettled: () => {
      submitting.current = false;
    },
  });

  const submit = () => {
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    if (duration === "trial") {
      trial.mutate({ id: store.id, plan, duration: trialLength }, finish("Trial started"));
      return;
    }
    activate.mutate(
      {
        id: store.id,
        plan,
        billingCycle: duration,
        amount: amount ?? 0,
        reference: reference.trim() || undefined,
        awardReferralReward: referralShown && awardReferral && referral.data?.eligible === true,
        paymentMethod,
        start: effectiveStart,
        rebateAmount: rebateCheck.valid ? rebateCheck.amount : undefined,
        rebateReason: rebateCheck.valid ? rebateCheck.reason : undefined,
      },
      finish(effectiveStart === "after_current" ? "Plan scheduled" : "Plan recorded"),
    );
  };

  return {
    plans,
    subscription,
    isLoadingPlans: config.isLoading,
    plan, setPlan,
    duration, setDuration,
    trialLength, setTrialLength,
    paymentMethod, setPaymentMethod,
    canQueue, queuedNote, start: effectiveStart, setStart,
    rebate, setRebate, rebateReason, setRebateReason,
    reference, setReference,
    askAmount, typedAmount, setTypedAmount, amount,
    referralShown, referral, awardReferral, setAwardReferral,
    outcome, isPending, canSubmit, submit,
  };
}
