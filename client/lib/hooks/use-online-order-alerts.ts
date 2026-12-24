"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { usePendingOnlineOrdersQuery } from "@/lib/hooks/use-online-orders";
import { useOnlineOrdersModal } from "@/lib/store/use-online-orders-modal";
import { describeNewOrders, takeNewOrders } from "@/lib/online-orders/alerts";
import { playNotificationChime } from "@/lib/notifications/chime";
import { resumeOwnFulfilments } from "@/lib/online-orders/recovery";
import { resolvePendingComplete } from "@/lib/online-orders/fulfilment";

export function useOnlineOrderAlerts(): void {
  const { pending, awaitingSale, storeId, dataUpdatedAt } = usePendingOnlineOrdersQuery();
  const { onOpen } = useOnlineOrdersModal();
  const pathname = usePathname();
  const resuming = useRef(false);

  useEffect(() => {
    if (!storeId || !dataUpdatedAt) return;
    const fresh = takeNewOrders(storeId, pending);
    if (fresh.length === 0) return;
    toast(describeNewOrders(fresh), {
      duration: 15_000,
      action: { label: "View", onClick: () => onOpen(fresh.length === 1 ? fresh[0].id : null) },
    });
    playNotificationChime("online_order");
  }, [storeId, dataUpdatedAt, pending, onOpen]);

  useEffect(() => {
    if (!storeId || !dataUpdatedAt || resuming.current) return;
    resuming.current = true;
    void (async () => {
      try {
        await resolvePendingComplete(storeId);
        await resumeOwnFulfilments(awaitingSale, storeId);
      } finally {
        resuming.current = false;
      }
    })();
  }, [storeId, dataUpdatedAt, awaitingSale]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("panel") === "online-orders") onOpen(params.get("order"));
  }, [pathname, onOpen]);
}
