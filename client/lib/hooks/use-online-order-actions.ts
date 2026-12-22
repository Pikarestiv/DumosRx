"use client";

import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { queryKeys } from "@/lib/query-keys";
import type { OnlineOrder } from "@/lib/types/online-order";
import { OFFLINE_MESSAGE, readApiFailure, refusalMessage } from "@/lib/online-orders/claim-messages";
import { recoverOrphanedSale } from "@/lib/online-orders/recovery";

type ActionName = "ready" | "cancel" | "recover";

// Server-confirmed only: a failure leaves the order as the server has it, with no optimistic local status.
export function useOnlineOrderActions(storeId: string | null) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<{ id: string; action: ActionName } | null>(null);

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.onlineOrders.list(storeId).queryKey });
    void queryClient.invalidateQueries({ queryKey: queryKeys.onlineOrders.pending(storeId).queryKey });
  }, [queryClient, storeId]);

  const run = useCallback(async (order: OnlineOrder, action: ActionName, call: () => Promise<string | null>) => {
    if (!navigator.onLine) {
      toast.error(OFFLINE_MESSAGE);
      return;
    }
    setBusy({ id: order.id, action });
    try {
      const message = await call();
      if (message) toast.success(message);
    } catch (error) {
      toast.error(refusalMessage(readApiFailure(error)));
    } finally {
      setBusy(null);
      refresh();
    }
  }, [refresh]);

  return {
    busy,
    markReady: (order: OnlineOrder) => run(order, "ready", async () => {
      const { emailed } = await apiClient.markOnlineOrderReady(order.id, storeId);
      return emailed ? "Customer emailed that their order is ready" : `Marked ready. No customer email, so call ${order.customer_phone ?? "the customer"}.`;
    }),
    cancel: (order: OnlineOrder) => run(order, "cancel", async () => {
      await apiClient.cancelOnlineOrder(order.id, storeId);
      return "Order cancelled";
    }),
    recover: (order: OnlineOrder) => run(order, "recover", async () => {
      if (!storeId) return null;
      const outcome = await recoverOrphanedSale(order, storeId);
      if (!outcome.ok) throw Object.assign(new Error(outcome.message), { status: 409 });
      return outcome.applied ? "Sale recorded on this till. It uploads with the next sync." : "This till already has the sale.";
    }),
  };
}
