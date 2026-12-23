import type { FailureGroupRow, SyncActivityRow } from "@/lib/db/queries/sync-activity";
import { classifyFailure, type FailureCause } from "./sync-failure";
import { actionPhrase } from "./sync-activity-labels";

export type QueuedState = "sending" | "waiting" | "retrying" | "stuck";

/** Exactly one state per queued change; only the failure reason can make it stuck. */
export function queuedState(
  row: Pick<SyncActivityRow, "last_error" | "retry_count" | "next_retry_at">,
  engineSyncing: boolean,
  now: number,
): QueuedState {
  const verdict = classifyFailure(row.last_error, row.retry_count);
  if (verdict?.stuck) return "stuck";
  const nextTry = row.next_retry_at ? Date.parse(row.next_retry_at) : NaN;
  const due = !Number.isFinite(nextTry) || nextTry <= now;
  if (engineSyncing && due) return "sending";
  return verdict ? "retrying" : "waiting";
}

export type CardFix = "support" | "sign_in" | "app_update" | "billing";

export interface StuckCard {
  key: string;
  cause: FailureCause;
  tableName: string;
  operation: string;
  count: number;
  attempts: number;
  oldest: string | null;
  code: string;
  errors: string[];
  title: string;
  body: string;
  fix: CardFix;
}

const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const PAST = new Map([
  ["DELETE", "Deleted"],
  ["INSERT", "Added"],
  ["UPDATE", "Changed"],
]);

function cardCopy(cause: FailureCause, operation: string, phrase: string, count: number, attempts: number, age: string): Pick<StuckCard, "title" | "body" | "fix"> {
  const made = PAST.get(operation) ?? "Made";
  const were = count === 1 ? "wasn't" : "weren't";
  const changes = `${count} change${count === 1 ? "" : "s"}`;
  switch (cause) {
    case "session":
      return { title: "Sign in to keep syncing", body: `${sentenceCase(changes)} ${count === 1 ? "is" : "are"} saved on this device and will send after you sign in.`, fix: "sign_in" };
    case "app_update":
      return { title: `Update DumosRx to send ${changes}`, body: "This app is older than the cloud expects. Update it and these send by themselves.", fix: "app_update" };
    case "plan_limit":
      return { title: `Your plan's limit stopped ${changes}`, body: "Upgrade your plan or remove something you no longer need, and these send by themselves.", fix: "billing" };
    case "sync_disabled":
      return { title: "Sync is switched off for this store", body: `${sentenceCase(changes)} ${count === 1 ? "is" : "are"} saved on this device. Send us a report and we'll switch it back on.`, fix: "support" };
    case "forbidden":
      return { title: `${count} ${phrase} ${were} allowed`, body: `${made} ${age}. The cloud says this account can't make this change. Ask the owner to check your role, or send us a report.`, fix: "support" };
    case "unsupported":
      return { title: `${count} ${phrase} can't be sent`, body: `${made} ${age}. The cloud doesn't accept this kind of change. Send us a report and we'll sort it out.`, fix: "support" };
    case "conflict":
      return { title: `${count} ${phrase} ${were} accepted`, body: `${made} ${age}. ${count === 1 ? "It conflicts" : "They conflict"} with data in the cloud, and trying again won't help. Send us a report and we'll fix it.`, fix: "support" };
    case "unknown":
    case "network":
    case "throttled":
    case "server":
      return { title: `${count} ${phrase} didn't go through`, body: `${made} ${age}. We tried ${attempts} times. Send us a report and we'll look into it.`, fix: "support" };
  }
}

/** One card per cause: the same action refused for the same reason is one
 *  problem, and an ended session is one problem whatever it holds up. */
export function buildStuckCards(groups: FailureGroupRow[], formatAge: (iso: string | null) => string): StuckCard[] {
  const cards = new Map<string, Omit<StuckCard, "title" | "body" | "fix">>();

  for (const group of groups) {
    const verdict = classifyFailure(group.last_error, group.attempts);
    if (!verdict?.stuck) continue;
    const key = verdict.cause === "session" ? "session" : `${verdict.cause}:${group.table_name}:${group.operation}`;
    const card = cards.get(key) ?? {
      key,
      cause: verdict.cause,
      tableName: group.table_name,
      operation: group.operation,
      count: 0,
      attempts: 0,
      oldest: group.oldest,
      code: verdict.code,
      errors: [],
    };
    card.count += group.count;
    card.attempts = Math.max(card.attempts, group.attempts);
    if (group.oldest && (!card.oldest || group.oldest < card.oldest)) card.oldest = group.oldest;
    card.errors.push(group.last_error);
    cards.set(key, card);
  }

  return Array.from(cards.values()).map((card) => ({
    ...card,
    ...cardCopy(card.cause, card.operation, actionPhrase(card.tableName, card.operation, card.count), card.count, card.attempts, formatAge(card.oldest)),
  }));
}

export function stuckRecordCount(cards: StuckCard[]): number {
  return cards.reduce((total, card) => total + card.count, 0);
}

/** Changes when the card's stuck set does: same cause, table, action, count and failures. */
export function stuckCardFingerprint(card: StuckCard): string {
  const source = [card.code, card.tableName, card.operation, card.count, card.oldest ?? "", ...[...card.errors].sort()].join("|");
  let hash = 5381;
  for (let i = 0; i < source.length; i++) hash = ((hash * 33) ^ source.charCodeAt(i)) >>> 0;
  return `${card.code}:${card.count}:${hash.toString(36)}`;
}
