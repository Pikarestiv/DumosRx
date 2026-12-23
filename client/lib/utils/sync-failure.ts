import { canonicaliseReason, STUCK_AFTER_ATTEMPTS } from "@/lib/db/sync-engine/sync-reasons";

export type FailureCause =
  | "conflict"
  | "forbidden"
  | "unsupported"
  | "app_update"
  | "plan_limit"
  | "sync_disabled"
  | "session"
  | "unknown"
  | "network"
  | "throttled"
  | "server";

export interface FailureVerdict {
  stuck: boolean;
  cause: FailureCause;
  code: string;
}

const STUCK_CAUSES = new Map<string, FailureCause>([
  ["forbidden", "forbidden"],
  ["unsupported_operation", "unsupported"],
  ["schema_mismatch", "app_update"],
  ["store_limit_exceeded", "plan_limit"],
  ["sync_disabled", "sync_disabled"],
]);

const CONSTRAINT_REFUSAL = /SQLSTATE\[23|integrity constraint|duplicate entry|foreign key/i;
const PARENT_NOT_SYNCED = /\b1452\b|cannot add or update a child row/i;
const SESSION_ENDED = /unauthenticated|\b401\b/i;
const NETWORK = /failed to fetch|network|timeout|timed out|abort|offline|ECONN/i;
const THROTTLED = /throttl|\b429\b|too many/i;

function stripMarker(raw: string): string {
  return raw.replace(/^\[REPORTED\]\s*/, "").trim();
}

/** Only the reason decides whether a change is stuck, never its age; an
 *  unrecognised reason is retried until the automatic attempts run out. */
export function classifyFailure(raw: string | null, attempts: number): FailureVerdict | null {
  if (!raw || !stripMarker(raw)) return null;
  const text = stripMarker(raw);
  const code = canonicaliseReason(text);

  if (SESSION_ENDED.test(text)) return { stuck: true, cause: "session", code: "unauthenticated" };
  if (CONSTRAINT_REFUSAL.test(text) && !PARENT_NOT_SYNCED.test(text)) return { stuck: true, cause: "conflict", code };

  const stuckCause = STUCK_CAUSES.get(code);
  if (stuckCause) return { stuck: true, cause: stuckCause, code };

  if (THROTTLED.test(text) || code === "sync_throttled") return { stuck: false, cause: "throttled", code };
  if (NETWORK.test(text)) return { stuck: false, cause: "network", code: "network" };
  if (code === "server_error" && !PARENT_NOT_SYNCED.test(text)) return { stuck: false, cause: "server", code };

  return attempts >= STUCK_AFTER_ATTEMPTS
    ? { stuck: true, cause: "unknown", code }
    : { stuck: false, cause: "unknown", code };
}

/** Refusals no resend of the same payload can change: automatic sync parks
 *  them until the record changes or someone presses Sync now. `forbidden`
 *  is left retrying: an owner session can accept it (A-165). */
export function isPermanentRefusal(raw: string | null): boolean {
  const verdict = classifyFailure(raw, 0);
  return !!verdict?.stuck && (verdict.cause === "conflict" || verdict.cause === "unsupported");
}

export const RETRY_COPY = new Map<FailureCause, string>([
  ["network", "Slow connection."],
  ["throttled", "Waiting for your plan's sync limit."],
  ["server", "The cloud had a problem."],
  ["unknown", "Didn't go through."],
]);
