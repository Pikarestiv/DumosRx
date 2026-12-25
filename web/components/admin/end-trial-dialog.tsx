import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  useEndTrialMutation,
  usePlanSchedule,
  type PlanTarget,
} from "@/lib/api/admin-hooks-plan-schedule";
import { formatDateSafe } from "@/lib/utils/date-utils";

const capitalise = (value: string) => `${value.charAt(0).toUpperCase()}${value.slice(1)}`;

export function EndTrialDialog({
  open,
  onOpenChange,
  target,
  targetName,
  onEnded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: PlanTarget | null;
  targetName?: string;
  onEnded?: () => void;
}) {
  const schedule = usePlanSchedule(open ? target : null);
  const endTrial = useEndTrialMutation();
  const trial = schedule.data?.trial ?? null;
  const scheduled = schedule.data?.scheduled ?? null;
  const coverEnds = schedule.data?.covered_after_trial_until ?? null;
  const name = targetName || "This account";
  const when = (value: string) => formatDateSafe(value, "dd/MM/yyyy HH:mm");

  const afterwards = scheduled
    ? coverEnds
      ? `Their queued ${capitalise(scheduled.plan)} plan moves up to start on ${when(coverEnds)}, when their other plan ends, with its full term.`
      : `Their queued ${capitalise(scheduled.plan)} plan starts now instead, with its full term.`
    : coverEnds
      ? `Their other plan keeps running until ${when(coverEnds)}.`
      : "Their account drops to the Free plan with no grace period, so paid features and extra staff seats stop at their next sync.";

  const description = schedule.isLoading
    ? "Checking the current plan..."
    : !trial
      ? `${name} has no active free trial to end.`
      : `${name} loses the rest of their ${capitalise(trial.plan)} trial (it was due to run until ${when(trial.end_date)}) straight away. ${afterwards} Paid subscriptions are not touched.`;

  const confirm = () => {
    if (!target) return;
    endTrial.mutate(target, {
      onSuccess: () => {
        toast.success("Trial Ended", { description: `Ended the free trial for ${name}.` });
        onOpenChange(false);
        onEnded?.();
      },
      onError: (err) => {
        toast.error("Action Failed", { description: err.message || "Failed to end the trial." });
      },
    });
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="End free trial?"
      description={description}
      confirmLabel="End Trial"
      confirmDisabled={!trial || endTrial.isPending}
      closeOnConfirm={false}
      onConfirm={confirm}
    />
  );
}
