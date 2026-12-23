import { queryClient } from "@/lib/query-client";
import { queryKeys } from "@/lib/query-keys";
import { getActiveStoreId } from "@/lib/db/core";
import type { OnlineOrdersResponse } from "@/lib/types/online-order";

export interface OnlineHold {
  orderCode: string;
  holder: string;
  deviceLabel: string;
}

const code = (id: string) => id.replace(/-/g, "").slice(0, 8).toUpperCase();

// Display data from the last online-order poll (up to 60 s old, absent offline): respected at the POS, never authority.
// The server's checks at allocate and complete are the real guard (device-tracking design 6.8).
export function onlineHoldFor(unitId: string): OnlineHold | null {
  const data = queryClient.getQueryData<OnlineOrdersResponse>(queryKeys.onlineOrders.pending(getActiveStoreId()).queryKey);
  const order = data?.orders?.find((o) => o.claim_live && o.allocated_unit_ids?.includes(unitId));
  if (!order) return null;
  return { orderCode: code(order.id), holder: order.claimed_by_name ?? "someone", deviceLabel: order.claimed_device_label ?? "Unnamed device" };
}

export function describeOnlineHold(hold: OnlineHold): string {
  return `Being packed for online order #${hold.orderCode} by ${hold.holder} on ${hold.deviceLabel}`;
}
