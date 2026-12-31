"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { formatCurrency, pluralize } from "@/lib/utils";
import { hasUnsyncedChanges, type UnsyncedSummary } from "@/lib/db/queries/unsynced-summary";
import { useStoreSwitchGuard } from "@/lib/hooks/use-store-switch-guard";
import {
  UNFINISHED_COUNT_WIPE_NOTE,
  useUnfinishedStockCountOnDevice,
} from "@/lib/hooks/use-stock-audit-draft";

interface StoreSwitchConfirmDialogProps {
  open: boolean;
  currentStoreName: string;
  targetStoreName?: string;
  isNewRegistration?: boolean;
  afterWipeNote?: string;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

const PIN_LENGTH = 4;
const haveOrHas = (n: number) => (n === 1 ? "hasn't" : "haven't");

export function unsyncedTitle({ sales, otherChanges }: UnsyncedSummary) {
  return sales > 0
    ? `${sales} ${pluralize(sales, "sale")} ${haveOrHas(sales)} synced`
    : `${otherChanges} ${pluralize(otherChanges, "change")} ${haveOrHas(otherChanges)} synced`;
}

function unsyncedMessage({ sales, salesTotal, otherChanges, currency }: UnsyncedSummary, target: string) {
  const lead = sales > 0 ? sales : otherChanges;
  const them = lead === 1 ? "it" : "them";
  const opening =
    sales > 0
      ? `${sales === 1 ? "It's" : "They're"} worth ${formatCurrency(salesTotal, currency ?? undefined)} and ${sales === 1 ? "exists" : "exist"} only on this device.`
      : `${lead === 1 ? "It exists" : "They exist"} only on this device.`;
  const others =
    sales > 0 && otherChanges > 0
      ? ` ${otherChanges} other ${pluralize(otherChanges, "change")} ${haveOrHas(otherChanges)} synced either.`
      : "";
  return `${opening} Setting it up for ${target} deletes ${them}.${others}`;
}

export function StoreSwitchConfirmDialog({ open, ...props }: StoreSwitchConfirmDialogProps) {
  return open ? <StoreSwitchDialogBody {...props} /> : null;
}

function StoreSwitchDialogBody({
  currentStoreName,
  targetStoreName,
  isNewRegistration = false,
  afterWipeNote,
  onConfirm,
  onCancel,
}: Omit<StoreSwitchConfirmDialogProps, "open">) {
  const guard = useStoreSwitchGuard(onConfirm);
  const wipesUnfinishedCount = useUnfinishedStockCountOnDevice(true);
  const [pin, setPin] = useState("");
  const { summary, syncState, busy, error } = guard;
  const unsynced = summary !== null && hasUnsyncedChanges(summary);
  const target = targetStoreName || (isNewRegistration ? "the new account" : "another store");

  const deleteWithPin = async () => {
    await guard.deleteAndContinue(pin);
    setPin("");
  };

  return (
    <AlertDialog open onOpenChange={(isOpen) => !isOpen && !busy && onCancel()}>
      <AlertDialogContent className="bg-background/95 backdrop-blur-sm border shadow-sm">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {summary === null
              ? "Checking this device"
              : unsynced
                ? unsyncedTitle(summary)
                : isNewRegistration
                  ? "Confirm New Account Setup"
                  : "Confirm Store Switch"}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
              {summary === null && <p>Looking for sales that haven&apos;t synced yet.</p>}
              {unsynced && <p>{unsyncedMessage(summary, target)}</p>}
              {summary !== null && !unsynced && (
                <>
                  <p>
                    This device is already configured with local data for{" "}
                    <strong className="text-foreground font-semibold">&ldquo;{currentStoreName}&rdquo;</strong>.
                  </p>
                  <p>
                    Setting it up for {target} will{" "}
                    <strong className="text-destructive font-semibold">permanently delete</strong> all current local
                    data (products, batches, sales and accounts).
                  </p>
                </>
              )}
              {wipesUnfinishedCount && summary !== null && <p>{UNFINISHED_COUNT_WIPE_NOTE}</p>}
              {afterWipeNote && summary !== null && <p>{afterWipeNote}</p>}
              {syncState === "failed" && (
                <p className="text-foreground">
                  The sync didn&apos;t finish, so they&apos;re still only on this device. Connect to the internet and
                  try again, or delete them with an owner&apos;s or admin&apos;s PIN.
                </p>
              )}
              {error && <p className="font-semibold text-destructive">{error}</p>}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>

        {syncState === "failed" && (
          <div className="flex flex-col items-center gap-3">
            <Label htmlFor="store-switch-delete-pin">Owner or admin PIN</Label>
            <InputOTP
              id="store-switch-delete-pin"
              aria-label="Owner or admin PIN"
              maxLength={PIN_LENGTH}
              value={pin}
              onChange={setPin}
              autoComplete="off"
              className="md:input-mode-numeric"
            >
              <InputOTPGroup>
                {Array.from({ length: PIN_LENGTH }, (_, i) => (
                  <InputOTPSlot key={i} index={i} />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </div>
        )}

        <AlertDialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={busy}>
            {unsynced || summary === null ? "Cancel" : "Keep Current Store"}
          </Button>
          {syncState === "failed" && (
            <Button
              variant="destructive"
              disabled={busy || pin.length < PIN_LENGTH}
              onClick={() => void deleteWithPin()}
            >
              Delete and continue
            </Button>
          )}
          {unsynced && (
            <Button onClick={() => void guard.syncFirst()} disabled={busy}>
              {syncState === "syncing" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Sync them first
            </Button>
          )}
          {summary !== null && !unsynced && (
            <Button variant="destructive" onClick={() => void guard.confirmWithNothingUnsynced()} disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isNewRegistration ? "Wipe & Link New Account" : "Wipe & Sync New Store"}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
