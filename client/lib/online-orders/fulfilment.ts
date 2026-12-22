import { apiClient } from "@/lib/api/client";
import { sync } from "@/lib/db/sync-engine";
import type { FulfilmentSnapshot } from "@/lib/types/online-order";
import { isNoAnswer, readApiFailure, refusalMessage, type ApiFailure } from "./claim-messages";
import { applySalePlan } from "./sale-plan";

export interface PendingComplete {
  orderId: string;
  claimToken: string;
  snapshot: FulfilmentSnapshot;
  savedAt: string;
}

export type CompleteOutcome =
  | { kind: "recorded"; replayed: boolean }
  | { kind: "refused"; failure: ApiFailure; message: string }
  | { kind: "unknown" };

const pendingKey = (storeId: string) => `dumosrx.onlineOrderClaim.${storeId}`;

export function readPendingComplete(storeId: string): PendingComplete | null {
  try {
    const raw = localStorage.getItem(pendingKey(storeId));
    const parsed = raw ? (JSON.parse(raw) as PendingComplete) : null;
    return parsed && typeof parsed.orderId === "string" && typeof parsed.claimToken === "string" && parsed.snapshot ? parsed : null;
  } catch {
    return null;
  }
}

function writePendingComplete(storeId: string, pending: PendingComplete | null): void {
  if (pending) localStorage.setItem(pendingKey(storeId), JSON.stringify(pending));
  else localStorage.removeItem(pendingKey(storeId));
}

export function pushRecordedSale(): void {
  void sync(true).catch(() => undefined);
}

// The till writes nothing until the server answers 200; an unanswered call stays a pending question, never a queued success.
export async function completeAndApply(
  storeId: string,
  orderId: string,
  claimToken: string,
  snapshot: FulfilmentSnapshot,
): Promise<CompleteOutcome> {
  writePendingComplete(storeId, { orderId, claimToken, snapshot, savedAt: new Date().toISOString() });
  let confirmed: { snapshot: FulfilmentSnapshot; replayed: boolean };
  try {
    confirmed = await apiClient.completeOnlineOrder(orderId, claimToken, snapshot, storeId);
  } catch (error) {
    const failure = readApiFailure(error);
    if (isNoAnswer(failure)) return { kind: "unknown" };
    writePendingComplete(storeId, null);
    return { kind: "refused", failure, message: refusalMessage(failure) };
  }

  await applySalePlan(confirmed.snapshot);
  writePendingComplete(storeId, null);
  pushRecordedSale();
  return { kind: "recorded", replayed: confirmed.replayed };
}

// Retries an unanswered complete with the same token before this till claims anything new.
export async function resolvePendingComplete(storeId: string): Promise<CompleteOutcome | null> {
  const pending = readPendingComplete(storeId);
  if (!pending) return null;
  return completeAndApply(storeId, pending.orderId, pending.claimToken, pending.snapshot);
}
