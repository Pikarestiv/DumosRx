"use client";

import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ActivatePlanReferralReward } from "@/components/admin/activate-plan-referral-reward";
import { ActivatePlanRebateFields } from "@/components/admin/activate-plan-rebate-fields";
import { ChangePlanDurations, ChangePlanPlans } from "@/components/admin/stores/change-plan-options";
import { useChangePlan } from "@/hooks/use-change-plan";
import { PAYMENT_METHODS, currentLine, currentPlan, showDate, type PaymentMethod } from "@/lib/admin/change-plan";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import { TRIAL_DURATIONS } from "@/lib/constants";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { currencySymbol } from "@/lib/utils/currency";
import { cn } from "@/lib/utils";
import type { AdminStoreSummary } from "@/lib/types/admin";

export interface ChangePlanDialogProps {
  store: AdminStoreSummary | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}

export function ChangePlanDialog({ store, isOpen, onOpenChange, onChanged }: ChangePlanDialogProps) {
  return (
    <Dialog open={isOpen && store !== null} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className={cn("gap-5 overflow-y-auto rounded-3xl border bg-background/95 shadow-sm backdrop-blur-sm sm:max-w-xl max-h-[90dvh]", MOBILE_SHEET_DIALOG)}
      >
        <DialogClose asChild>
          <Button variant="ghost" size="icon" aria-label="Close" className="absolute top-4 right-4 h-11 w-11 rounded-xl bg-slate-100 dark:bg-slate-800">
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </DialogClose>
        {store && (
          <ChangePlanForm
            store={store}
            onDone={() => {
              onOpenChange(false);
              onChanged();
            }}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

const FIELD = "h-11 rounded-xl";

function ChangePlanForm({ store, onDone, onCancel }: { store: AdminStoreSummary; onDone: () => void; onCancel: () => void }) {
  const { user } = useAdminAuthStore();
  const form = useChangePlan(store, checkIsSuperAdmin(user?.role), onDone);
  const { outcome } = form;
  const isTrial = form.duration === "trial";
  const branches = store.owner_store_count ?? 1;

  return (
    <>
      <DialogHeader className="pr-12 text-left">
        <DialogTitle className="font-serif text-2xl font-bold">Change plan</DialogTitle>
        <DialogDescription>{currentLine(store.name, form.subscription)}</DialogDescription>
      </DialogHeader>

      <ChangePlanPlans plans={form.plans} value={form.plan} current={currentPlan(form.subscription)} onChange={form.setPlan} />
      <ChangePlanDurations value={form.duration} onChange={form.setDuration} />

      {isTrial ? (
        <div className="grid gap-2">
          <Label htmlFor="change-plan-trial-length">Trial length</Label>
          <Select value={form.trialLength} onValueChange={form.setTrialLength}>
            <SelectTrigger id="change-plan-trial-length" className={cn(FIELD, "w-full")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {TRIAL_DURATIONS.map((each) => (
                <SelectItem key={each} value={each}>{each}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="change-plan-starts">Starts</Label>
            <Input id="change-plan-starts" readOnly value={showDate(outcome.starts)} className={cn(FIELD, "bg-slate-50 dark:bg-slate-900")} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="change-plan-method">How they paid</Label>
            <Select value={form.paymentMethod} onValueChange={(value) => form.setPaymentMethod(value as PaymentMethod)}>
              <SelectTrigger id="change-plan-method" aria-label="How they paid" className={cn(FIELD, "w-full")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                {PAYMENT_METHODS.map((each) => (
                  <SelectItem key={each.value} value={each.value}>{each.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {form.askAmount && (
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="change-plan-amount">Amount paid ({currencySymbol(store.currency)})</Label>
              <Input
                id="change-plan-amount"
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                required
                className={FIELD}
                value={form.typedAmount}
                onChange={(event) => form.setTypedAmount(event.target.value)}
              />
              <p className="text-xs text-slate-600 dark:text-slate-400">Plan prices are set in naira, so type what they paid in {store.currency}.</p>
            </div>
          )}
          {form.canQueue && (
            <div className="grid gap-1 sm:col-span-2">
              <Label htmlFor="change-plan-after-current" className="flex min-h-11 cursor-pointer items-center gap-3 font-normal">
                <Checkbox
                  id="change-plan-after-current"
                  checked={form.start === "after_current"}
                  disabled={form.queuedNote !== null}
                  aria-describedby={form.queuedNote ? "change-plan-queued" : undefined}
                  onCheckedChange={(checked) => form.setStart(checked === true ? "after_current" : "now")}
                />
                Start when the current plan ends
              </Label>
              {form.queuedNote && <p id="change-plan-queued" className="text-sm text-slate-600 dark:text-slate-400">{form.queuedNote}</p>}
            </div>
          )}
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="change-plan-reference">Payment reference</Label>
            <Input id="change-plan-reference" placeholder="Optional" className={FIELD} value={form.reference} onChange={(event) => form.setReference(event.target.value)} />
          </div>
          <div className="grid gap-4 sm:col-span-2">
            <ActivatePlanRebateFields
              rebate={form.rebate}
              reason={form.rebateReason}
              onRebateChange={form.setRebate}
              onReasonChange={form.setRebateReason}
            />
          </div>
        </div>
      )}

      {form.referralShown && (
        <div className="grid gap-2">
          <ActivatePlanReferralReward
            preview={form.referral.data}
            isLoading={form.referral.isLoading}
            paidAmount={form.amount}
            checked={form.awardReferral}
            onCheckedChange={form.setAwardReferral}
          />
          {form.askAmount && (
            <p className="text-xs text-amber-800 dark:text-amber-300">DumosRx still works out the referrer&apos;s reward as if this amount were naira.</p>
          )}
        </div>
      )}

      <div className="space-y-1 rounded-2xl bg-slate-50 p-4 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-300" aria-live="polite">
        <p>{outcome.blockedReason ?? outcome.summary}</p>
        {branches > 1 && (
          <p>Plans belong to the owner, so this applies to all {branches} of {store.owner}&apos;s stores.</p>
        )}
      </div>

      <DialogFooter className="gap-2">
        <Button variant="outline" className="h-11 font-semibold" onClick={onCancel} disabled={form.isPending}>
          Cancel
        </Button>
        <Button className="h-11 font-semibold" disabled={!form.canSubmit} onClick={form.submit}>
          {form.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {outcome.confirmLabel}
        </Button>
      </DialogFooter>
    </>
  );
}
