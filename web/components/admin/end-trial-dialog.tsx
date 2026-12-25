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
  const trial = schedule.data?.current?.is_trial ? schedule.data.current : null;
  const scheduled = schedule.data?.scheduled ?? null;
  const name = targetName || "This account";

  const description = schedule.isLoading
    ? "Checking the current plan..."
    : !trial
      ? `${name} has no active free trial to end.`
      : `${name} loses the rest of their ${capitalise(trial.plan)} trial (it was due to run until ${formatDateSafe(trial.end_date, "dd/MM/yyyy HH:mm")}) straight away. ${
          scheduled
            ? `Their queued ${capitalise(scheduled.plan)} plan starts now instead, with its full term.`
            : "Their account drops to the Free plan with no grace period, so paid features and extra staff seats stop at their next sync."
        } Paid subscriptions are not touched.`;

  const confirm = () => {
    if (!target) return;
    endTrial.mutate(target, {
      onSuccess: () => {
        toast.success("Trial Ended", { description: `Ended the free trial for ${name}.` });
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
      onConfirm={confirm}
    />
  );
}
