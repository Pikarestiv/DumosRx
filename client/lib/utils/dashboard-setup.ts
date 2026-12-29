import { STORAGE_KEYS } from "@/lib/storage-keys";
import { readUserEntry, writeUserEntry } from "@/lib/utils/per-user-storage";

const DAY_MS = 86_400_000;
export const SETUP_HIDE_DAYS = 30;
export const TRIAL_WARNING_DAYS = 7;

export type SetupRow =
  | { id: "trial"; daysLeft: number }
  | { id: "business-info"; percentage: number }
  | { id: "expiry-dates"; missing: number }
  | { id: "install" };

export interface SetupInputs {
  now: Date;
  canManageSettings: boolean;
  canManageBilling: boolean;
  profilePercentage: number;
  missingExpiryCount: number;
  installed: boolean;
  trial: { isTrial?: boolean; expiryDate: string | null } | null | undefined;
  hiddenAt: string | null;
}

function trialEnd(trial: SetupInputs["trial"]): number | null {
  if (!trial?.isTrial || !trial.expiryDate) return null;
  const end = new Date(trial.expiryDate).getTime();
  return Number.isFinite(end) ? end : null;
}

export function buildSetupRows(input: SetupInputs): SetupRow[] {
  const now = input.now.getTime();
  const hiddenAt = input.hiddenAt ? new Date(input.hiddenAt).getTime() : NaN;
  const hiddenUntil = Number.isFinite(hiddenAt) ? hiddenAt + SETUP_HIDE_DAYS * DAY_MS : -Infinity;
  const rows: SetupRow[] = [];

  const end = input.canManageBilling ? trialEnd(input.trial) : null;
  if (end !== null && end > now && end - now <= TRIAL_WARNING_DAYS * DAY_MS) {
    const windowStart = end - TRIAL_WARNING_DAYS * DAY_MS;
    const hiddenInWindow = now < hiddenUntil && hiddenAt >= windowStart;
    if (!hiddenInWindow) rows.push({ id: "trial", daysLeft: Math.ceil((end - now) / DAY_MS) });
  }

  if (input.canManageSettings && now >= hiddenUntil) {
    if (input.profilePercentage < 100) rows.push({ id: "business-info", percentage: input.profilePercentage });
    if (input.missingExpiryCount > 0) rows.push({ id: "expiry-dates", missing: input.missingExpiryCount });
    if (!input.installed) rows.push({ id: "install" });
  }
  return rows;
}

export function readSetupHiddenAt(userId: string): string | null {
  return readUserEntry<{ hiddenAt: string }>(STORAGE_KEYS.dashboardSetupHidden, userId)?.hiddenAt ?? null;
}

export function writeSetupHiddenAt(userId: string, hiddenAt: string): void {
  writeUserEntry(STORAGE_KEYS.dashboardSetupHidden, userId, { hiddenAt });
}
