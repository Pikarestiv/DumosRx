import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const REBATE_REASON_MAX_LENGTH = 120;

export type RebateCheck =
  | { valid: true; amount?: number; reason?: string; error: null }
  | { valid: false; error: string };

export function checkRebate(rebate: string, reason: string): RebateCheck {
  const trimmedReason = reason.trim();
  const amount = rebate.trim() === "" ? 0 : Number(rebate);
  if (!Number.isFinite(amount) || amount < 0) return { valid: false, error: "Enter a rebate of 0 or more." };
  if (amount > 0 && trimmedReason === "") return { valid: false, error: "Give a reason for the rebate." };
  if (amount === 0 && trimmedReason !== "") return { valid: false, error: "Enter the rebate amount, or clear the reason." };
  return amount > 0 ? { valid: true, amount, reason: trimmedReason, error: null } : { valid: true, error: null };
}

export function ActivatePlanRebateFields({
  rebate,
  reason,
  onRebateChange,
  onReasonChange,
}: {
  rebate: string;
  reason: string;
  onRebateChange: (value: string) => void;
  onReasonChange: (value: string) => void;
}) {
  const { error } = checkRebate(rebate, reason);

  return (
    <div className="grid gap-3">
      <div className="grid gap-3">
        <Label htmlFor="activate-plan-rebate">Rebate (₦, optional)</Label>
        <Input
          id="activate-plan-rebate"
          type="number"
          step="any"
          min={0}
          inputMode="decimal"
          className="h-12 rounded-xl"
          placeholder="e.g. 30000"
          value={rebate}
          onChange={(e) => onRebateChange(e.target.value)}
        />
      </div>
      <div className="grid gap-3">
        <Label htmlFor="activate-plan-rebate-reason">Rebate reason</Label>
        <Input
          id="activate-plan-rebate-reason"
          className="h-12 rounded-xl"
          placeholder="e.g. referral rebate"
          maxLength={REBATE_REASON_MAX_LENGTH}
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
        />
      </div>
      <p className={`text-xs ${error ? "text-rose-500" : "text-muted-foreground"}`}>
        {error ?? "Recorded beside the payment. Amount Paid stays the cash received; revenue and the referral reward use it, not the rebate."}
      </p>
    </div>
  );
}
