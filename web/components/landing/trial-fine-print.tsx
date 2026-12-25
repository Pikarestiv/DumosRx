"use client";

import { useLandingPricing } from "@/hooks/use-landing-pricing";
import { lowestPaidMonthly } from "@/lib/landing/plan-receipts";
import { formatNaira } from "@/lib/landing/pos-demo";

export function TrialFinePrint() {
  const { trialDays, receipts } = useLandingPricing();
  const from = lowestPaidMonthly(receipts);
  return (
    <p className="mt-3.5 text-base sm:mt-4.5">
      {trialDays} days free, no card needed.{from !== null && ` Then from ${formatNaira(from)} a month.`}
    </p>
  );
}
