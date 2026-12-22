import { apiClient } from "@/lib/api/client";
import { query } from "@/lib/db/core";
import { pullBeforeCount } from "@/lib/hooks/use-pre-audit-sync";
import { getDeviceId } from "@/lib/utils/device-id";
import type { FulfilmentSnapshot, OnlineOrder } from "@/lib/types/online-order";
import { OFFLINE_MESSAGE, readApiFailure, refusalMessage } from "./claim-messages";
import { pushRecordedSale } from "./fulfilment";
import { applySalePlan, SnapshotRecordsMissingError } from "./sale-plan";

export type RecoveryOutcome = { ok: true; applied: boolean } | { ok: false; message: string };

async function hasLocalSale(saleId: string | null | undefined): Promise<boolean> {
  if (!saleId) return false;
  const rows = await query<{ id: string }>("SELECT id FROM sales WHERE id = ? LIMIT 1", [saleId]);
  return rows.length > 0;
}

async function applyHandedOut(fetchSnapshot: () => Promise<{ snapshot: FulfilmentSnapshot }>): Promise<RecoveryOutcome> {
  try {
    const { snapshot } = await fetchSnapshot();
    const result = await applySalePlan(snapshot);
    if (result === "applied") pushRecordedSale();
    return { ok: true, applied: result === "applied" };
  } catch (error) {
    if (error instanceof SnapshotRecordsMissingError) return { ok: false, message: error.message };
    return { ok: false, message: refusalMessage(readApiFailure(error)) };
  }
}

// Manager action on another till (online-order design 5.6): pull first so the snapshot's batches exist here, then write the original rows.
export async function recoverOrphanedSale(order: OnlineOrder, storeId: string): Promise<RecoveryOutcome> {
  if (!navigator.onLine) return { ok: false, message: OFFLINE_MESSAGE };
  const pulled = await pullBeforeCount();
  if (pulled?.state === "failed" || pulled?.state === "stale") {
    return { ok: false, message: "This till couldn't sync first. Check the connection and try again." };
  }
  return applyHandedOut(() => apiClient.recoverOnlineOrderSale(order.id, storeId));
}

// The fulfilling till finishing its own write the server already confirmed (D-30); logged on the server, no manager needed.
export async function resumeOwnFulfilments(awaiting: OnlineOrder[], storeId: string): Promise<number> {
  const deviceId = getDeviceId();
  let resumed = 0;
  for (const order of awaiting) {
    if (order.fulfilled_device_id !== deviceId || !order.has_snapshot || order.sale_state === "recorded") continue;
    if (await hasLocalSale(order.fulfilment_sale_id)) continue;
    const outcome = await applyHandedOut(() => apiClient.resumeOnlineOrderSale(order.id, storeId));
    if (outcome.ok && outcome.applied) resumed++;
  }
  return resumed;
}
