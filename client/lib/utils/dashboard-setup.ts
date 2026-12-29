import { STORAGE_KEYS } from "@/lib/storage-keys";
import { readUserEntry, writeUserEntry } from "@/lib/utils/per-user-storage";

const DAY_MS = 86_400_000;
export const SETUP_HIDE_DAYS = 7;
export const TRIAL_WARNING_DAYS = 7;

export type SetupRow =
  | { id: "trial"; daysLeft: number }
  | { id: "business-info"; percentage: number }
  | { id: "expiry-dates"; missing: number }
  | { id: "install" }
  | { id: "store-profile" }
  | { id: "cloud-account" }
  | { id: "no-staff" }
  | { id: "widget" };

type TrialInputs = Pick<SetupInputs, "now" | "canManageBilling" | "trial" | "hiddenAt">;

export interface SetupInputs {
  now: Date;
  canManageSettings: boolean;
  canManageBilling: boolean;
  profilePercentage: number;
  missingExpiryCount: number;
  installed: boolean;
  trial: { isTrial?: boolean; expiryDate: string | null } | null | undefined;
  hiddenAt: string | null;
  isAdmin: boolean;
  hasStoreProfile: boolean;
  cloudLinked: boolean;
  staffCount: number | undefined;
  widgetPrompt: boolean;
  tracksExpiry: boolean;
}

function trialEnd(trial: SetupInputs["trial"]): number | null {
  if (!trial?.isTrial || !trial.expiryDate) return null;
  const end = new Date(trial.expiryDate).getTime();
  return Number.isFinite(end) ? end : null;
}

function hiddenWindow(hiddenAtIso: string | null): { hiddenAt: number; hiddenUntil: number } {
  const hiddenAt = hiddenAtIso ? new Date(hiddenAtIso).getTime() : NaN;
  return { hiddenAt, hiddenUntil: Number.isFinite(hiddenAt) ? hiddenAt + SETUP_HIDE_DAYS * DAY_MS : -Infinity };
}

export function buildTrialSetupRow(input: TrialInputs): Extract<SetupRow, { id: "trial" }> | null {
  const now = input.now.getTime();
  const { hiddenAt, hiddenUntil } = hiddenWindow(input.hiddenAt);
  const end = input.canManageBilling ? trialEnd(input.trial) : null;
  if (end === null || end <= now || end - now > TRIAL_WARNING_DAYS * DAY_MS) return null;
  const hiddenInWindow = now < hiddenUntil && hiddenAt >= end - TRIAL_WARNING_DAYS * DAY_MS;
  return hiddenInWindow ? null : { id: "trial", daysLeft: Math.ceil((end - now) / DAY_MS) };
}

export function buildSetupRows(input: SetupInputs): SetupRow[] {
  const now = input.now.getTime();
  const { hiddenUntil } = hiddenWindow(input.hiddenAt);
  const rows: SetupRow[] = [];

  const trial = buildTrialSetupRow(input);
  if (trial) rows.push(trial);

  if (input.isAdmin && now >= hiddenUntil) {
    if (!input.hasStoreProfile) rows.push({ id: "store-profile" });
    if (!input.cloudLinked) rows.push({ id: "cloud-account" });
    if (input.staffCount === 0) rows.push({ id: "no-staff" });
  }

  if (input.canManageSettings && now >= hiddenUntil) {
    if (input.profilePercentage < 100) rows.push({ id: "business-info", percentage: input.profilePercentage });
    if (input.tracksExpiry && input.missingExpiryCount > 0) rows.push({ id: "expiry-dates", missing: input.missingExpiryCount });
    if (!input.installed) rows.push({ id: "install" });
  }

  if (input.isAdmin && input.cloudLinked && input.widgetPrompt && now >= hiddenUntil) rows.push({ id: "widget" });
  return rows;
}

export function readSetupHiddenAt(userId: string): string | null {
  return readUserEntry<{ hiddenAt: string }>(STORAGE_KEYS.dashboardSetupHidden, userId)?.hiddenAt ?? null;
}

export function writeSetupHiddenAt(userId: string, hiddenAt: string): void {
  writeUserEntry(STORAGE_KEYS.dashboardSetupHidden, userId, { hiddenAt });
}
