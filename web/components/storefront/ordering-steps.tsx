"use client";

import { useStorefrontI18n } from "@/components/storefront/storefront-i18n-provider";
import { DISPLAY_FONT } from "@/lib/storefront-styles";
import { paymentStepBody, type PaymentWays } from "@/lib/storefront-payment-ways";

const STEP_KINDS = new Map<string, "pharmacy" | "restaurant">([
  ["pharmacy", "pharmacy"],
  ["restaurant", "restaurant"],
]);

interface OrderingStepsProps {
  storeType?: string | null;
  hasServices?: boolean;
  paymentWays: PaymentWays;
}

export function OrderingSteps({ storeType, hasServices = false, paymentWays }: OrderingStepsProps) {
  const { t, locale } = useStorefrontI18n();
  const kind = STEP_KINDS.get(storeType ?? "") ?? "retail";
  const isPharmacy = kind === "pharmacy";
  const steps = hasServices
    ? [
        { title: t("steps.choose.title"), body: [t("steps.choose.body.services"), isPharmacy ? t("steps.choose.rxNote") : ""].join(" ").trim() },
        { title: t("steps.pay.title"), body: paymentStepBody(locale, paymentWays, "services") },
        { title: t("steps.collect.title.services"), body: t("steps.collect.body.services") },
      ]
    : [
        { title: t("steps.choose.title"), body: t(`steps.choose.body.${kind}`) },
        { title: t("steps.pay.title"), body: paymentStepBody(locale, paymentWays) },
        { title: t("steps.collect.title"), body: t(`steps.collect.body.${kind}`) },
      ];

  return (
    <section aria-label={t("steps.heading")} className="space-y-6">
      <h2 className={`${DISPLAY_FONT} text-2xl sm:text-3xl`}>{t("steps.heading")}</h2>
      <ol className="grid gap-8 border-t-2 border-[color:var(--sf-ink)] pt-6 sm:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step.title} className="space-y-2">
            <p className="text-sm opacity-70 [font-family:var(--sf-font-price)]">{String(index + 1).padStart(2, "0")}</p>
            <h3 className="text-lg font-semibold">{step.title}</h3>
            <p className="text-sm leading-relaxed opacity-80">{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
