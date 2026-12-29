import { formatDistance } from "date-fns";

export type HeadlineKind = "sign_in" | "stuck" | "offline" | "syncing" | "unreachable" | "waiting" | "up_to_date" | "disabled";
export type HeadlineTone = "amber" | "grey" | "blue" | "emerald";

export interface HeadlineInput {
  impersonating: boolean;
  linked: boolean;
  sessionEnded: boolean;
  stuckCards: number;
  stuckChanges: number;
  online: boolean;
  syncing: boolean;
  progress: { sent: number; total: number } | null;
  lastAttemptFailed: boolean;
  planRefusal?: PlanRefusal | null;
  canManageBilling?: boolean;
  visible: number;
  queued: number;
  nextSyncAt: string | null;
  formatTime: (iso: string) => string;
}

export type PlanRefusal = "sync_disabled" | "store_limit_exceeded";

export const PLAN_REFUSALS: ReadonlySet<string> = new Set<PlanRefusal>(["sync_disabled", "store_limit_exceeded"]);

export interface SyncHeadline {
  kind: HeadlineKind;
  tone: HeadlineTone;
  title: string;
  sentence: string;
  badge: string | null;
  badgeShort: string | null;
  fix?: "billing";
  stale?: boolean;
  progress?: { sent: number; total: number };
}

const changes = (n: number) => `${n} change${n === 1 ? "" : "s"}`;
const saved = (n: number) => `${changes(n)} ${n === 1 ? "is" : "are"} saved on this device`;

const DAY_MS = 86_400_000;
const STALE_KINDS: ReadonlySet<HeadlineKind> = new Set<HeadlineKind>(["up_to_date", "offline", "unreachable"]);

export function withStaleSync(headline: SyncHeadline, visible: number, lastSyncAt: string | null, now: number = Date.now()): SyncHeadline {
  const last = lastSyncAt ? Date.parse(lastSyncAt) : NaN;
  if (visible > 0 || !STALE_KINDS.has(headline.kind) || !(now - last > DAY_MS)) return headline;
  const age = `${formatDistance(last, now)} ago`;
  return { ...headline, tone: "grey", badge: `Synced ${age}`, badgeShort: age, stale: true };
}

export function deriveSyncHeadline(input: HeadlineInput): SyncHeadline {
  const n = input.visible;

  if (input.impersonating) {
    return { kind: "disabled", tone: "grey", title: "Sync is off in a support session", sentence: "Support access is read-only; nothing is sent or received.", badge: "Sync off", badgeShort: null };
  }
  if (!input.linked || input.sessionEnded) {
    return {
      kind: "sign_in",
      tone: "amber",
      title: input.linked ? "Sign in to keep syncing" : "Link this device to keep syncing",
      sentence: !input.linked
        ? `${n > 0 ? saved(n) : "Changes are saved on this device"} but not backed up. Link it in Settings > Data & sync with the owner's login or a code from the owner.`
        : n > 0 ? `${saved(n)} and will send after you sign in.` : "New changes are saved on this device until you sign in.",
      badge: input.linked ? "Sign in" : "Not linked",
      badgeShort: null,
    };
  }
  if (input.planRefusal) {
    const them = n === 1 ? "it" : "them";
    const lead = n > 0 ? `${sentenceCase(saved(n))}.` : "Your work is saved on this device.";
    const action = input.planRefusal === "sync_disabled"
      ? `back ${n > 0 ? them : "it"} up and sync other devices`
      : "sync this store again";
    return {
      kind: "disabled",
      tone: "grey",
      title: input.planRefusal === "sync_disabled" ? "Cloud sync isn't included in your plan" : "This store is over your plan's store limit",
      sentence: input.canManageBilling ? `${lead} Upgrade to ${action}.` : `${lead} Ask the owner to upgrade the plan to ${action}.`,
      badge: "Sync off",
      badgeShort: null,
      ...(input.canManageBilling ? { fix: "billing" as const } : {}),
    };
  }
  if (input.stuckCards > 0) {
    const others = Math.max(0, n - input.stuckChanges);
    return {
      kind: "stuck",
      tone: "amber",
      title: input.stuckCards === 1 ? "1 thing needs you" : `${input.stuckCards} things need you`,
      sentence: others > 0
        ? `Everything is saved on this device. ${others} other ${others === 1 ? "change is" : "changes are"} sending as normal.`
        : "Everything is saved on this device.",
      badge: `${input.stuckCards} stuck`,
      badgeShort: String(input.stuckCards),
    };
  }
  if (!input.online) {
    return {
      kind: "offline",
      tone: "grey",
      title: "Waiting for internet",
      sentence: n > 0 ? `${saved(n)}. They'll send by themselves when you're back online.` : "New changes are saved on this device and send when you're back online.",
      badge: n > 0 ? `Offline · ${n}` : "Offline",
      badgeShort: n > 0 ? String(n) : null,
    };
  }
  if (input.syncing) {
    const total = Math.max(input.progress?.total ?? n, 0);
    const sent = Math.min(input.progress?.sent ?? 0, total);
    return {
      kind: "syncing",
      tone: "blue",
      title: total > 0 ? `Sending ${sent} of ${changes(total)}` : "Syncing",
      sentence: "You can keep selling while this runs.",
      badge: n > 0 ? `Syncing ${n}` : "Syncing",
      badgeShort: n > 0 ? String(n) : null,
      progress: { sent, total },
    };
  }
  if (input.lastAttemptFailed) {
    return {
      kind: "unreachable",
      tone: "grey",
      title: "We can't reach DumosRx right now",
      sentence: n > 0 ? `${saved(n)}. They'll send on the next try.` : "Nothing is waiting to send. We'll try again on the next sync.",
      badge: n > 0 ? `${n} waiting` : "Can't reach cloud",
      badgeShort: n > 0 ? String(n) : null,
    };
  }
  if (input.queued > 0) {
    const shown = Math.max(n, 1);
    return {
      kind: "waiting",
      tone: "grey",
      title: input.nextSyncAt ? `Next sync at ${input.formatTime(input.nextSyncAt)}` : `${changes(shown)} waiting to send`,
      sentence: input.nextSyncAt ? `${saved(shown)} and will go then.` : `${sentenceCase(saved(shown))}. Press Sync now to send ${shown === 1 ? "it" : "them"}.`,
      badge: `${shown} waiting`,
      badgeShort: String(shown),
    };
  }
  return { kind: "up_to_date", tone: "emerald", title: "Up to date", sentence: "Everything on this device is in the cloud.", badge: null, badgeShort: null };
}

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function nextScheduledSync(lastSync: string | null, autoEnabled: boolean, intervalMinutes: number, now: number): string | null {
  if (!autoEnabled || intervalMinutes <= 0) return null;
  const base = lastSync ? Date.parse(lastSync) : NaN;
  const next = (Number.isFinite(base) ? base : now) + intervalMinutes * 60_000;
  return next > now ? new Date(next).toISOString() : null;
}
