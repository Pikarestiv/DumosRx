import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  referralRewardAmount,
  type ReferralRewardPreview,
} from "@/lib/api/admin-hooks-referrals";

export function ActivatePlanReferralReward({
  preview,
  isLoading,
  paidAmount,
  checked,
  onCheckedChange,
}: {
  preview: ReferralRewardPreview | undefined;
  isLoading: boolean;
  paidAmount: number | null;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const disabledReason = isLoading
    ? "Checking referral eligibility..."
    : !preview
      ? "Could not check referral eligibility."
      : preview.reason;
  const rewardLabel =
    preview && paidAmount !== null
      ? `₦${referralRewardAmount(paidAmount, preview.reward_percentage).toLocaleString()}`
      : "Enter the amount paid";

  return (
    <div className="grid gap-2 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
      <div className="flex items-start gap-3">
        <Checkbox
          id="award-referral-reward"
          checked={checked}
          disabled={!!disabledReason}
          onCheckedChange={(value) => onCheckedChange(value === true)}
        />
        <Label htmlFor="award-referral-reward" className="leading-snug">
          Award referrer&apos;s reward
        </Label>
      </div>
      {disabledReason ? (
        <p className="text-xs text-muted-foreground">{disabledReason}</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          {preview?.referrer_name} gets {preview?.reward_percentage}% of the amount paid:{" "}
          <span className="font-semibold text-slate-900 dark:text-white">{rewardLabel}</span>
        </p>
      )}
    </div>
  );
}
