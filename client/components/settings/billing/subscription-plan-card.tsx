"use client";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Check, Loader2 } from "lucide-react";
import { SETTINGS_CARD_SURFACE } from "@/components/settings/shared/settings-card";
import type { SubscriptionPlanCatalogEntry } from "@/lib/constants/subscription-plans-catalog";
import { isCurrentPlan } from "@/lib/utils/billing-pricing";
import { cn } from "@/lib/utils";

interface SubscriptionPlanCardProps {
  plan: SubscriptionPlanCatalogEntry;
  isDiscounted: boolean;
  discountedPrice: number;
  formatPrice: (price: number) => string;
  currentPlanName: string | undefined;
  isTrial: boolean;
  canRenewCurrent: boolean;
  isStatusLoading: boolean;
  onSubscribe: (planId: string, amount: number, planName: string) => void;
  onDowngradeRequest: (plan: { id: string; amount: number; name: string }) => void;
  isCurrentPlanHigherWeight: (planId: string) => boolean;
  loading: string | null;
  paymentTabOpen: boolean;
}

export function planButtonLabel(planName: string, isCurrent: boolean, isLower: boolean, canRenewCurrent: boolean) {
  if (isCurrent) return canRenewCurrent ? "Subscribe" : "Current plan";
  return isLower ? `Switch to ${planName}` : `Choose ${planName}`;
}

export function SubscriptionPlanCard({
  plan,
  isDiscounted,
  discountedPrice,
  formatPrice,
  currentPlanName,
  isTrial,
  canRenewCurrent,
  isStatusLoading,
  onSubscribe,
  onDowngradeRequest,
  isCurrentPlanHigherWeight,
  loading,
  paymentTabOpen,
}: SubscriptionPlanCardProps) {
  const isCurrent = isCurrentPlan(currentPlanName, plan.id);
  const isLower = isCurrentPlanHigherWeight(plan.id);
  const isPrimary = isCurrent && canRenewCurrent;

  return (
    <section
      aria-label={plan.name}
      className={cn(SETTINGS_CARD_SURFACE, "flex h-full flex-col p-5", isCurrent && "border-2 border-primary dark:border-primary")}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-lg font-semibold">{plan.name}</h3>
        {isStatusLoading ? (
          <Skeleton className="h-5 w-20 rounded-full" />
        ) : (
          isCurrent && (
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
              {isTrial ? "Your trial" : "Current plan"}
            </span>
          )
        )}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{plan.description}</p>
      <div className="mt-5 flex items-baseline gap-1">
        {isDiscounted ? (
          <>
            <span className="mr-2 text-base font-semibold text-muted-foreground line-through">{plan.price}</span>
            <span className="text-3xl font-bold tracking-tight text-emerald-600">{formatPrice(discountedPrice)}</span>
          </>
        ) : (
          <span className="text-3xl font-bold tracking-tight">{plan.price}</span>
        )}
        <span className="text-sm text-muted-foreground">{plan.period}</span>
      </div>
      <ul className="mt-4 flex-1 space-y-2">
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2 text-sm">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            {feature}
          </li>
        ))}
      </ul>
      <Button
        className="mt-5 w-full"
        variant={isPrimary ? "default" : "outline"}
        disabled={(isCurrent && !canRenewCurrent) || loading !== null || paymentTabOpen || isStatusLoading}
        onClick={() =>
          isLower
            ? onDowngradeRequest({ id: plan.id, amount: plan.numericPrice, name: plan.name })
            : onSubscribe(plan.id, plan.numericPrice, plan.name)
        }
      >
        {loading === plan.id ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          planButtonLabel(plan.name, isCurrent, isLower, canRenewCurrent)
        )}
      </Button>
    </section>
  );
}
