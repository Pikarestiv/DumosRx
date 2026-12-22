"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { usePendingOnlineOrdersQuery } from "@/lib/hooks/use-online-orders";
import { useOnlineOrderChime } from "@/lib/store/use-online-order-chime";
import { useOnlineOrdersModal } from "@/lib/store/use-online-orders-modal";
import { describeNewOrders, playOnlineOrderChime, takeNewOrders } from "@/lib/online-orders/alerts";
import { resumeOwnFulfilments } from "@/lib/online-orders/recovery";
import { resolvePendingComplete } from "@/lib/online-orders/fulfilment";

// Layout-level: polls the active store, toasts and chimes once per new order, and finishes this till's own confirmed writes.
export function useOnlineOrderAlerts(): void {
  const { pending, awaitingSale, storeId, dataUpdatedAt } = usePendingOnlineOrdersQuery();
  const chimeEnabled = useOnlineOrderChime((s) => s.chimeEnabled);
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
    if (chimeEnabled) playOnlineOrderChime();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one alert per fresh poll, not per chime toggle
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
