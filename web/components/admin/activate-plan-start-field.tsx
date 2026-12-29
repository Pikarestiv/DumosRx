import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AdminPlanSchedule, PlanStart } from "@/lib/api/admin-hooks-plan-schedule";

const when = (value: string) => formatDateSafe(value, "dd/MM/yyyy HH:mm", "an unknown date");
const planLabel = (plan: string, isTrial = false) =>
  `${plan.charAt(0).toUpperCase()}${plan.slice(1)}${isTrial ? " trial" : " plan"}`;

export function ActivatePlanStartField({
  schedule,
  isLoading,
  value,
  onValueChange,
}: {
  schedule: AdminPlanSchedule | undefined;
  isLoading: boolean;
  value: PlanStart;
  onValueChange: (value: PlanStart) => void;
}) {
  const current = schedule?.current ?? null;
  const scheduled = schedule?.scheduled ?? null;

  const hint = scheduled
    ? `${planLabel(scheduled.plan)} already scheduled to start on ${when(scheduled.start_date)}. Only one plan can be queued at a time.`
    : !current
      ? isLoading
        ? "Checking the current plan..."
        : "No current plan, so this plan starts now."
      : value === "now"
        ? current.is_trial
          ? `Replaces the current ${planLabel(current.plan, true)} straight away; its time left until ${when(current.end_date)} is not kept.`
          : `Starts now; the paid time left on the current ${planLabel(current.plan)} until ${when(current.end_date)} carries over onto it.`
        : `The current ${planLabel(current.plan, current.is_trial)} keeps running until ${when(current.end_date)}, then this plan takes over.`;

  return (
    <div className="grid gap-3">
      <Label htmlFor="activate-plan-start">Start</Label>
      <Select value={value} onValueChange={(next) => onValueChange(next as PlanStart)}>
        <SelectTrigger id="activate-plan-start" className="w-full h-12 rounded-xl">
          <SelectValue placeholder="Select start" />
        </SelectTrigger>
        <SelectContent className="rounded-xl">
          <SelectItem value="now">Now</SelectItem>
          <SelectItem value="after_current" disabled={!current || !!scheduled}>
            {current
              ? `After the current plan ends (${when(current.end_date)})`
              : "After the current plan ends"}
          </SelectItem>
        </SelectContent>
      </Select>
      <p
        className={
          scheduled
            ? "text-xs font-medium text-amber-600 dark:text-amber-400"
            : "text-xs text-muted-foreground"
        }
      >
        {hint}
      </p>
    </div>
  );
}
