import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const REBATE_REASON_MAX_LENGTH = 120;
export const REBATE_MAX = 9999999999.99;
const NAIRA_WITH_KOBO = /^\d+(\.\d{1,2})?$/;

export type RebateCheck =
  | { valid: true; amount?: number; reason?: string; error: null }
  | { valid: false; error: string };

export function checkRebate(rebate: string, reason: string): RebateCheck {
  const trimmedReason = reason.trim();
  const trimmedRebate = rebate.trim();
  if (trimmedRebate !== "" && !NAIRA_WITH_KOBO.test(trimmedRebate))
    return { valid: false, error: "Enter the rebate in naira, with at most 2 decimal places (e.g. 30000 or 12500.50)." };
  const amount = trimmedRebate === "" ? 0 : Number(trimmedRebate);
  if (amount > REBATE_MAX) return { valid: false, error: `The rebate can be at most ₦${REBATE_MAX.toLocaleString()}.` };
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
          placeholder="e.g. Referral discount"
          maxLength={REBATE_REASON_MAX_LENGTH}
          aria-describedby="activate-plan-rebate-reason-note"
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
        />
        <p id="activate-plan-rebate-reason-note" className="text-xs text-muted-foreground">
          The store owner sees this reason in their Billing history.
        </p>
      </div>
      <p className={`text-xs ${error ? "text-rose-500" : "text-muted-foreground"}`}>
        {error ?? "Recorded beside the payment. Amount Paid stays the cash received; revenue and the referral reward use it, not the rebate."}
      </p>
    </div>
  );
}
