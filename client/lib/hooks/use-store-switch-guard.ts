import { useEffect, useState } from "react";
import { sync } from "@/lib/db/sync-engine";
import { getUnsyncedSummary, hasUnsyncedChanges, type UnsyncedSummary } from "@/lib/db/queries/unsynced-summary";
import { isOwnerOrAdminPin } from "@/lib/db/queries/auth";
import {
  checkLoginLockout,
  formatLockoutRemaining,
  recordLoginFailure,
  recordLoginSuccess,
} from "@/lib/utils/login-lockout";

const DELETE_LOCKOUT_KEY = "store-switch-delete-unsynced";
export const WRONG_DELETE_PIN = "That PIN isn't an owner's or admin's on this device.";
export const MORE_CHANGES_ARRIVED = "More changes arrived while this was open. Check the numbers again.";

export type StoreSwitchSyncState = "idle" | "syncing" | "failed";

const noLargerThan = (latest: UnsyncedSummary, shown: UnsyncedSummary) =>
  latest.sales <= shown.sales && latest.salesTotal <= shown.salesTotal && latest.otherChanges <= shown.otherChanges;

/** Holds a store switch back while sales or other changes exist only on this device; see docs/state-machines/06-device-linking-and-till-sessions.md. */
export function useStoreSwitchGuard(onConfirm: () => void | Promise<void>) {
  const [summary, setSummary] = useState<UnsyncedSummary | null>(null);
  const [syncState, setSyncState] = useState<StoreSwitchSyncState>("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getUnsyncedSummary().then((found) => {
      if (!cancelled) setSummary(found);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const run = async (step: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await step();
    } finally {
      setBusy(false);
    }
  };

  const proceedIf = async (allowed: (latest: UnsyncedSummary) => boolean, refusal: string | null) => {
    const latest = await getUnsyncedSummary();
    if (!allowed(latest)) {
      setSummary(latest);
      setError(refusal);
      return;
    }
    await onConfirm();
  };

  const confirmWithNothingUnsynced = () => run(() => proceedIf((latest) => !hasUnsyncedChanges(latest), null));

  const syncFirst = () =>
    run(async () => {
      setSyncState("syncing");
      await sync(true).catch((err: unknown) => console.warn("Sync before store switch failed", err));
      const latest = await getUnsyncedSummary();
      setSummary(latest);
      if (hasUnsyncedChanges(latest)) {
        setSyncState("failed");
        return;
      }
      setSyncState("idle");
      await onConfirm();
    });

  const deleteAndContinue = (pin: string) =>
    run(async () => {
      const lockout = checkLoginLockout(DELETE_LOCKOUT_KEY);
      if (lockout.locked) {
        setError(`Too many wrong PINs. Try again in ${formatLockoutRemaining(lockout.remainingMs)}.`);
        return;
      }
      if (!(await isOwnerOrAdminPin(pin))) {
        recordLoginFailure(DELETE_LOCKOUT_KEY);
        setError(WRONG_DELETE_PIN);
        return;
      }
      recordLoginSuccess(DELETE_LOCKOUT_KEY);
      const shown = summary;
      await proceedIf((latest) => !!shown && noLargerThan(latest, shown), MORE_CHANGES_ARRIVED);
    });

  return { summary, syncState, busy, error, confirmWithNothingUnsynced, syncFirst, deleteAndContinue };
}
