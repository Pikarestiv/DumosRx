import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { formatStoreMoney, titleCase } from "@/lib/admin/store-row-format";
import { PAID_PLANS, isPaidPlan, planBlurb, planPrice, type PaidPlan, type PlanDuration } from "@/lib/admin/change-plan";
import { cn } from "@/lib/utils";
import type { SubscriptionConfig } from "@/lib/types/admin";

const DURATIONS: Array<{ value: PlanDuration; label: string }> = [
  { value: "monthly", label: "One month" },
  { value: "yearly", label: "One year" },
  { value: "trial", label: "Free trial" },
];

const naira = (amount: number | null) => (amount === null ? "" : formatStoreMoney(amount, "NGN"));

export function ChangePlanPlans({
  plans,
  value,
  current,
  onChange,
}: {
  plans: Partial<SubscriptionConfig> | undefined;
  value: PaidPlan;
  current: PaidPlan | null;
  onChange: (plan: PaidPlan) => void;
}) {
  return (
    <div className="grid gap-2">
      <p id="change-plan-plan" className="text-sm font-semibold text-slate-900 dark:text-white">Plan</p>
      <RadioGroup value={value} onValueChange={(next) => isPaidPlan(next) && onChange(next)} aria-labelledby="change-plan-plan">
        {PAID_PLANS.map((plan) => {
          const blurb = plan === current ? "What they have now" : planBlurb(plans, plan);
          return (
            <Label
              key={plan}
              htmlFor={`change-plan-${plan}`}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 p-4 font-normal dark:border-slate-800",
                value === plan && "border-primary bg-primary/5",
              )}
            >
              <RadioGroupItem id={`change-plan-${plan}`} value={plan} className="mt-1" />
              <span className="flex-1 space-y-1">
                <span className="block font-semibold text-slate-900 dark:text-white">{titleCase(plan)}</span>
                {blurb && <span className="block text-sm text-slate-600 dark:text-slate-400">{blurb}</span>}
              </span>
              <span className="text-right">
                <span className="block font-semibold text-slate-900 dark:text-white">{naira(planPrice(plans, plan, "monthly"))}</span>
                {planPrice(plans, plan, "yearly") !== null && (
                  <span className="block text-sm text-slate-600 dark:text-slate-400">{naira(planPrice(plans, plan, "yearly"))} a year</span>
                )}
              </span>
            </Label>
          );
        })}
      </RadioGroup>
    </div>
  );
}

export function ChangePlanDurations({ value, onChange }: { value: PlanDuration; onChange: (duration: PlanDuration) => void }) {
  return (
    <div className="grid gap-2">
      <p id="change-plan-duration" className="text-sm font-semibold text-slate-900 dark:text-white">For how long</p>
      <RadioGroup
        value={value}
        onValueChange={(next) => {
          const picked = DURATIONS.find((each) => each.value === next);
          if (picked) onChange(picked.value);
        }}
        aria-labelledby="change-plan-duration"
        className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"
      >
        {DURATIONS.map((each) => (
          <Label
            key={each.value}
            htmlFor={`change-plan-duration-${each.value}`}
            className={cn(
              "flex min-h-11 cursor-pointer items-center justify-center rounded-lg text-sm font-medium text-slate-600 has-focus-visible:ring-2 has-focus-visible:ring-ring dark:text-slate-300",
              value === each.value && "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white",
            )}
          >
            <RadioGroupItem id={`change-plan-duration-${each.value}`} value={each.value} className="sr-only" />
            {each.label}
          </Label>
        ))}
      </RadioGroup>
    </div>
  );
}
