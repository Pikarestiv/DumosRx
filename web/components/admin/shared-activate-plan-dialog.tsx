import { useState } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { currencySymbol } from "@/lib/utils/currency";
import { ActivatePlanReferralReward } from "@/components/admin/activate-plan-referral-reward";
import { ActivatePlanStartField } from "@/components/admin/activate-plan-start-field";
import { ActivatePlanRebateFields, checkRebate } from "@/components/admin/activate-plan-rebate-fields";
import { useReferralRewardPreview } from "@/lib/api/admin-hooks-referrals";
import {
  usePlanSchedule,
  type ActivatePlanInput,
  type PlanStart,
  type PlanTarget,
} from "@/lib/api/admin-hooks-plan-schedule";

interface SharedActivatePlanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetName?: string;
  currency?: string | null;
  target?: PlanTarget | null;
  onConfirm: (input: ActivatePlanInput) => void;
  isPending: boolean;
}

export function SharedActivatePlanDialog({
  open,
  onOpenChange,
  targetName,
  currency,
  target = null,
  onConfirm,
  isPending,
}: SharedActivatePlanDialogProps) {
  const [plan, setPlan] = useState("pro");
  const [billingCycle, setBillingCycle] = useState("monthly");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [rebate, setRebate] = useState("");
  const [rebateReason, setRebateReason] = useState("");
  const [awardReferralReward, setAwardReferralReward] = useState(false);
  const [start, setStart] = useState<PlanStart>("now");
  const formKey = open ? `${target?.kind}:${target?.id}` : null;
  const [seenFormKey, setSeenFormKey] = useState(formKey);
  if (formKey !== seenFormKey) {
    setSeenFormKey(formKey);
    if (formKey !== null) {
      setPlan("pro");
      setBillingCycle("monthly");
      setAmount("");
      setReference("");
      setRebate("");
      setRebateReason("");
      setAwardReferralReward(false);
      setStart("now");
    }
  }
  const rewardPreview = useReferralRewardPreview(open ? target : null);
  const schedule = usePlanSchedule(open ? target : null);
  const isAlreadyScheduled = !!schedule.data?.scheduled;

  const amountValue = Number(amount);
  const isAmountValid = amount.trim() !== "" && !Number.isNaN(amountValue) && amountValue > 0;
  const rebateCheck = checkRebate(rebate, rebateReason);
  const canConfirm = isAmountValid && rebateCheck.valid && !isAlreadyScheduled && !schedule.isLoading;

  const handleConfirm = () => {
    if (!canConfirm || !rebateCheck.valid) return;
    onConfirm({
      plan,
      billingCycle,
      amount: amountValue,
      reference: reference.trim() || undefined,
      rebateAmount: rebateCheck.amount,
      rebateReason: rebateCheck.reason,
      awardReferralReward: awardReferralReward && rewardPreview.data?.eligible === true,
      start: schedule.data?.current ? start : "now",
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-106.25 rounded-3xl">
        <DialogHeader>
          <DialogTitle className="text-xl">Activate Paid Plan</DialogTitle>
          <DialogDescription>
            Record a payment settled outside checkout (e.g. bank transfer) and
            activate the plan for{" "}
            <span className="font-bold text-slate-900 dark:text-white">
              {targetName || "this account"}
            </span>
            .
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 py-4">
          <div className="grid gap-3">
            <Label>Plan Tier</Label>
            <Select value={plan} onValueChange={setPlan}>
              <SelectTrigger className="w-full h-12 rounded-xl">
                <SelectValue placeholder="Select plan" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="starter">Starter Plan</SelectItem>
                <SelectItem value="pro">Pro Plan</SelectItem>
                <SelectItem value="enterprise">Enterprise Plan</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-3">
            <Label>Billing Cycle</Label>
            <Select value={billingCycle} onValueChange={setBillingCycle}>
              <SelectTrigger className="w-full h-12 rounded-xl">
                <SelectValue placeholder="Select billing cycle" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="monthly">Monthly</SelectItem>
                <SelectItem value="yearly">Yearly</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {target && (
            <ActivatePlanStartField
              schedule={schedule.data}
              isLoading={schedule.isLoading}
              value={start}
              onValueChange={setStart}
            />
          )}
          <div className="grid gap-3">
            <Label>Amount Paid ({currencySymbol(currency)})</Label>
            <Input
              type="number"
              step="any"
              min={0}
              inputMode="decimal"
              className="h-12 rounded-xl"
              placeholder="e.g. 8000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <ActivatePlanRebateFields
            rebate={rebate}
            reason={rebateReason}
            onRebateChange={setRebate}
            onReasonChange={setRebateReason}
          />
          <div className="grid gap-3">
            <Label>Reference / Note (optional)</Label>
            <Input
              className="h-12 rounded-xl"
              placeholder="e.g. bank ref number"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </div>
          {target && (
            <ActivatePlanReferralReward
              preview={rewardPreview.data}
              isLoading={rewardPreview.isLoading}
              paidAmount={isAmountValid ? amountValue : null}
              checked={awardReferralReward}
              onCheckedChange={setAwardReferralReward}
            />
          )}
        </div>
        <DialogFooter className="gap-2 sm:space-x-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="rounded-xl h-11"
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button
            onClick={handleConfirm}
            className="rounded-xl h-11 bg-indigo-600 hover:bg-indigo-700 text-white"
            disabled={isPending || !canConfirm}
          >
            {isPending ? (
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
            ) : null}
            {start === "after_current" && schedule.data?.current ? "Schedule Plan" : "Activate Plan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
