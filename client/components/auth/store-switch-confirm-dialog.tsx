"use client";

import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { getSyncQueueCount } from "@/lib/db/queries/setup";
import { pluralize } from "@/lib/utils";
import {
  UNFINISHED_COUNT_WIPE_NOTE,
  useUnfinishedStockCountOnDevice,
} from "@/lib/hooks/use-stock-audit-draft";

interface StoreSwitchConfirmDialogProps {
  open: boolean;
  currentStoreName: string;
  targetStoreName?: string;
  isNewRegistration?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

function useUnsyncedChangeCount(enabled: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void getSyncQueueCount()
      .catch(() => 0)
      .then((found) => {
        if (!cancelled) setCount(found);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return enabled ? count : 0;
}

export function StoreSwitchConfirmDialog({
  open,
  currentStoreName,
  targetStoreName,
  isNewRegistration = false,
  onConfirm,
  onCancel,
}: StoreSwitchConfirmDialogProps) {
  const wipesUnfinishedCount = useUnfinishedStockCountOnDevice(open);
  const unsyncedCount = useUnsyncedChangeCount(open);

  const switchPhrase = isNewRegistration
    ? "Linking this device to the new account you just created will"
    : targetStoreName
      ? `Signing in to “${targetStoreName}” will`
      : "Syncing a different store will";

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onCancel();
      }}
      title={isNewRegistration ? "Confirm New Account Setup" : "Confirm Store Switch"}
      description={
        <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <p>
            This device is already configured with local data for{" "}
            <strong className="text-foreground font-semibold">&ldquo;{currentStoreName}&rdquo;</strong>.
          </p>
          <p>
            {switchPhrase}{" "}
            <strong className="text-destructive font-semibold">permanently DELETE</strong> all current local data
            (products, batches, sales, and accounts)
            {isNewRegistration ? " to make room for the new, empty store." : " and replace it with the new store's data."}
          </p>
          {unsyncedCount > 0 && (
            <p className="font-semibold text-destructive">
              {unsyncedCount} {pluralize(unsyncedCount, "change")} on this device {unsyncedCount === 1 ? "has" : "have"}{" "}
              not been synced to the cloud yet and will be lost.
            </p>
          )}
          {wipesUnfinishedCount && <p>{UNFINISHED_COUNT_WIPE_NOTE}</p>}
          <p className="font-semibold text-foreground mt-2">Do you want to proceed?</p>
        </div>
      }
      confirmLabel={isNewRegistration ? "Wipe & Link New Account" : "Wipe & Sync New Store"}
      cancelLabel="Keep Current Store"
      variant="destructive"
      onConfirm={onConfirm}
    />
  );
}
