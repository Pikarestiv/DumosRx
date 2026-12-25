import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
        onOpenChange(false);
        onEnded?.();
      },
      onError: (err) => {
        toast.error("Action Failed", { description: err.message || "Failed to end the trial." });
      },
    });
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="bg-background/95 backdrop-blur-sm border shadow-sm rounded-3xl">
        <AlertDialogHeader>
          <AlertDialogTitle>End free trial?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-xl" disabled={endTrial.isPending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            className="rounded-xl"
            disabled={!trial || endTrial.isPending}
            onClick={(event) => {
              event.preventDefault();
              confirm();
            }}
          >
            End Trial
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
