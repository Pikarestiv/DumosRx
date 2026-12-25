"use client";

import { useState } from "react";
import { useLandingPricing } from "@/hooks/use-landing-pricing";
import { yearlySaving, type BillingPeriod } from "@/lib/landing/plan-receipts";
import { formatNaira } from "@/lib/landing/pos-demo";
import { cn } from "@/lib/utils";
import { PlanReceipt } from "./plan-receipt";
import { H2, LEAD } from "./section-heading";

export function PricingSection() {
  const { receipts, trialDays, trialPlanName } = useLandingPricing();
  const [billing, setBilling] = useState<BillingPeriod>("month");
  const [chosen, setChosen] = useState("starter");
  const selected = receipts.some((receipt) => receipt.id === chosen) ? chosen : receipts[0]?.id;
  const saving = yearlySaving(receipts);
  const periods: { id: BillingPeriod; label: string }[] = [
    { id: "month", label: "Monthly" },
    { id: "year", label: saving ? `Yearly, ${saving}` : "Yearly" },
  ];

  return (
    <section id="pricing" className="bg-lp-tint px-5 py-10.5 sm:px-[5vw] sm:py-[clamp(64px,8vw,112px)]">
      <div className="mx-auto max-w-310">
        <div className="mb-5.5 flex flex-wrap items-end justify-between gap-x-12 gap-y-4.5 sm:mb-[clamp(32px,4vw,48px)]">
          <div>
            <h2 className={H2}>Plain prices in naira</h2>
            <p className={cn(LEAD, "mt-3.5 max-w-[52ch]")}>
              Every new shop gets {trialPlanName} free for {trialDays} days. We don't ask for a card to start.
            </p>
          </div>
          <div role="group" aria-label="Billing period" className="inline-flex w-full rounded-[14px] bg-white p-1.25 sm:w-auto">
            {periods.map((period) => (
              <button
                key={period.id}
                type="button"
                aria-pressed={billing === period.id}
                onClick={() => setBilling(period.id)}
                className={cn(
                  "min-h-11.5 flex-auto rounded-[10px] px-2 text-[15.5px] font-semibold sm:px-4.5 sm:text-base",
                  billing === period.id ? "bg-lp-ink text-white" : "text-lp-ink",
                )}
              >
                {period.label}
              </button>
            ))}
          </div>
        </div>

        <div role="group" aria-label="Choose a plan" className="mb-3.5 grid grid-cols-4 gap-1.5 sm:hidden">
          {receipts.map((receipt) => {
            const price = billing === "year" ? receipt.priceYearly : receipt.priceMonthly;
            return (
              <button
                key={receipt.id}
                type="button"
                aria-pressed={selected === receipt.id}
                onClick={() => setChosen(receipt.id)}
                className={cn(
                  "min-h-15 rounded-xl px-0.5 py-1.5 text-sm leading-snug font-semibold",
                  selected === receipt.id ? "bg-lp-ink text-white" : "bg-white/50 text-lp-ink",
                )}
              >
                {receipt.name}
                <span className="block text-[13.5px] font-medium tabular-nums">{formatNaira(price)}</span>
              </button>
            );
          })}
        </div>

        <div className="grid gap-4.5 sm:grid-cols-2 lp-wide:grid-cols-4">
          {receipts.map((receipt) => (
            <PlanReceipt key={receipt.id} receipt={receipt} billing={billing} selected={selected === receipt.id} />
          ))}
        </div>

        <p className="mt-5 max-w-[78ch] text-[17px] leading-normal text-lp-ink/75 sm:mt-7">
          <b className="text-lp-ink">In every plan, Free included:</b> offline checkout, stock by batch, and expiry and low-stock alerts.
        </p>
      </div>
    </section>
  );
}
