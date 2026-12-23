import { STORAGE_KEYS } from "@/lib/storage-keys";
import type { SyncOutcome } from "./sync-outcome-read";
import { canonicaliseReason } from "./sync-reasons";
import { SYNC_DISABLED_IMPERSONATION_MESSAGE } from "@/lib/utils/impersonation";
import type { SyncResult } from "./types";
import { STORE_REFUSED_MESSAGE } from "./store-refusal";

// Defined here rather than in index.ts, which imports this module:
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-sync-engine-sync-outcome-ts-L6
export const SYNC_IN_PROGRESS_ERROR = "Sync already in progress";

const PUSH_BATCHES_FAILED_SUFFIX = "batch(es) failed to push; will retry automatically";

export function pushBatchesFailedError(failedBatches: number): string {
  return `${failedBatches} ${PUSH_BATCHES_FAILED_SUFFIX}`;
}

export function isPushBatchesFailedError(error: unknown): boolean {
  return typeof error === "string" && error.endsWith(PUSH_BATCHES_FAILED_SUFFIX);
}

export const READ_ONLY_TAB_MESSAGE =
  "This tab is read-only. Switch to the tab where DumosRx is active to sync.";

// Pre-flight refusals, not attempts.
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-sync-engine-sync-outcome-ts-L14
const NOT_AN_ATTEMPT = new Set<string>([
  SYNC_IN_PROGRESS_ERROR,
  SYNC_DISABLED_IMPERSONATION_MESSAGE,
  READ_ONLY_TAB_MESSAGE,
]);

// `canonicaliseReason` knows the SERVER's refusal vocabulary, so every sync-level failure collapsed to "other" — including the stuck-push case…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#db-sync-engine-sync-outcome-ts-L27
const PLAN_REFUSAL_CODES = new Map([
  ["SYNC_DISABLED", "sync_disabled"],
  ["STORE_LIMIT_EXCEEDED", "store_limit_exceeded"],
  ["SYNC_THROTTLED", "throttled"],
]);

const PLAN_REFUSAL_MESSAGES: [RegExp, string][] = [
  [/Cloud sync is disabled on your current plan/i, "sync_disabled"],
  [/^Sync rejected\. Your .* plan limits you to/i, "store_limit_exceeded"],
  [/^Sync limit reached/i, "throttled"],
];

function classifyReason(error: unknown, code?: string): string {
  const message = typeof error === "string" ? error : error ? String(error) : "";
  const planReason = (code && PLAN_REFUSAL_CODES.get(code)) ?? PLAN_REFUSAL_MESSAGES.find(([pattern]) => pattern.test(message))?.[1];
  if (planReason) return planReason;

  if (/^Offline/i.test(message) || /network|Failed to fetch/i.test(message)) {
    return "network";
  }
  if (/^Unauthenticated/i.test(message)) return "unauthenticated";
  if (/batch\(es\) failed to push/i.test(message)) return "batches_failed";
  if (/throttl/i.test(message)) return "throttled";
  if (message === STORE_REFUSED_MESSAGE) return "store_refused";

  return canonicaliseReason(message || null);
}

export { readSyncOutcome, type SyncOutcome } from "./sync-outcome-read";

export function recordSyncOutcome(result: SyncResult): void {
  if (typeof window === "undefined") return;
  if (typeof result.error === "string" && NOT_AN_ATTEMPT.has(result.error)) return;

  const outcome: SyncOutcome = {
    at: new Date().toISOString(),
    success: result.success,
    pushed: result.pushed ?? 0,
    pulled: result.pulled ?? 0,
    reason: result.success ? null : classifyReason(result.error, result.code),
  };

  try {
    localStorage.setItem(STORAGE_KEYS.lastSyncOutcome, JSON.stringify(outcome));
  } catch {
    /* storage unavailable; the outcome is a diagnostic, never load-bearing */
  }
}

// sync() resolves on failure too, which toast.promise would show as success.
export function failUnlessSucceeded(run: Promise<SyncResult>): Promise<SyncResult> {
  return run.then((result) =>
    result.success ? result : Promise.reject(new Error(typeof result.error === "string" ? result.error : "")),
  );
}
