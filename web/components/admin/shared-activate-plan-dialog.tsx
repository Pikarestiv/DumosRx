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
import {
  useReferralRewardPreview,
  type ReferralRewardTarget,
} from "@/lib/api/admin-hooks-referrals";

interface SharedActivatePlanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetName?: string;
  currency?: string | null;
  referralTarget?: ReferralRewardTarget | null;
  onConfirm: (
    plan: string,
    billingCycle: string,
    amount: number,
    reference: string | undefined,
    awardReferralReward: boolean,
  ) => void;
  isPending: boolean;
}

export function SharedActivatePlanDialog({
  open,
  onOpenChange,
  targetName,
  currency,
  referralTarget = null,
  onConfirm,
  isPending,
}: SharedActivatePlanDialogProps) {
  const [plan, setPlan] = useState("pro");
  const [billingCycle, setBillingCycle] = useState("monthly");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [awardReferralReward, setAwardReferralReward] = useState(false);
  const rewardPreview = useReferralRewardPreview(open ? referralTarget : null);

  const amountValue = Number(amount);
  const isAmountValid = amount.trim() !== "" && !Number.isNaN(amountValue) && amountValue >= 0;

  const handleConfirm = () => {
    if (!isAmountValid) return;
    onConfirm(
      plan,
      billingCycle,
      amountValue,
      reference.trim() || undefined,
      awardReferralReward && rewardPreview.data?.eligible === true,
    );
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
          <div className="grid gap-3">
            <Label>Reference / Note (optional)</Label>
            <Input
              className="h-12 rounded-xl"
              placeholder="e.g. bank ref number"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </div>
          {referralTarget && (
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
            disabled={isPending || !isAmountValid}
          >
            {isPending ? (
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
            ) : null}
            Activate Plan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
