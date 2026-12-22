"use client";

import { useMemo, useState } from "react";
import { AlertCircle, Loader2, PackageOpen, WifiOff } from "lucide-react";
import { useOnlineOrdersModal } from "@/lib/store/use-online-orders-modal";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useStore } from "@/lib/context/store-context";
import { useUppercaseDisplayClass } from "@/lib/hooks/use-uppercase-display";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useOnlineOrdersList } from "@/lib/hooks/use-online-orders";
import { useOnlineOrderActions } from "@/lib/hooks/use-online-order-actions";
import type { OnlineOrder } from "@/lib/types/online-order";
import { OnlineOrderCard } from "./online-order-card";
import { OnlineOrderFulfilDialog } from "./online-order-fulfil-dialog";

function mergeById(orders: OnlineOrder[], awaiting: OnlineOrder[]): OnlineOrder[] {
  const seen = new Set(orders.map((o) => o.id));
  return [...orders, ...awaiting.filter((o) => !seen.has(o.id))];
}

function ListState({ isOnline, allowed, isLoading, isError, onRetry, empty }: { isOnline: boolean; allowed: boolean; isLoading: boolean; isError: boolean; onRetry: () => void; empty: boolean }) {
  if (!allowed) return <EmptyState icon={PackageOpen} title="Online orders aren't available on this till" className="py-8" />;
  if (!isOnline) return <EmptyState icon={WifiOff} title="You're offline" description="Online orders need an internet connection. Regular sales keep working." className="py-8" />;
  if (isLoading) {
    return (
      <div className="flex justify-center p-8" role="status" aria-label="Loading online orders">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (isError) {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center" role="alert">
        <AlertCircle className="h-8 w-8 text-destructive" />
        <p className="text-sm">Couldn&apos;t load online orders. Check the connection and try again.</p>
        <Button variant="outline" onClick={onRetry}>Try again</Button>
      </div>
    );
  }
  if (empty) return <EmptyState icon={PackageOpen} title="No online orders found" className="py-8" />;
  return null;
}

export function OnlineOrdersModal() {
  const { isOpen, onClose, focusOrderId } = useOnlineOrdersModal();
  const { storeProfile } = useStore();
  const capsClass = useUppercaseDisplayClass();
  const canManage = useHasPermission("manage_online_store");
  const canCancel = useHasPermission("void_refund_sales");
  const { data, isLoading, isError, refetch, isOnline, allowed, storeId } = useOnlineOrdersList(isOpen);
  const actions = useOnlineOrderActions(storeId);
  const [fulfilling, setFulfilling] = useState<{ order: OnlineOrder; takeover: boolean } | null>(null);
  const [cancelling, setCancelling] = useState<OnlineOrder | null>(null);

  const orders = useMemo(() => mergeById(data?.orders ?? [], data?.awaiting_sale ?? []), [data]);
  const state = <ListState isOnline={isOnline} allowed={allowed} isLoading={isLoading} isError={isError} onRetry={() => void refetch()} empty={orders.length === 0} />;
  const showList = allowed && isOnline && !isLoading && !isError && orders.length > 0;

  return (
    <>
      <ResponsiveModal open={isOpen} onOpenChange={(open) => !open && onClose()} title={<>Online Orders</>} className="max-w-4xl max-h-[80vh] flex flex-col">
        <div className="flex-1 pr-4 overflow-y-auto max-h-[60vh]">
          {showList ? (
            <div className="space-y-4">
              {orders.map((order) => (
                <OnlineOrderCard
                  key={order.id}
                  order={order}
                  currency={storeProfile?.currency}
                  capsClass={capsClass}
                  highlighted={order.id === focusOrderId}
                  isOnline={isOnline}
                  busyAction={actions.busy?.id === order.id ? actions.busy.action : null}
                  permissions={{ canManage, canCancel }}
                  onFulfil={(o, takeover) => setFulfilling({ order: o, takeover })}
                  onMarkReady={(o) => void actions.markReady(o)}
                  onCancel={setCancelling}
                  onRecover={(o) => void actions.recover(o)}
                />
              ))}
            </div>
          ) : (
            state
          )}
        </div>
      </ResponsiveModal>

      <OnlineOrderFulfilDialog order={fulfilling?.order ?? null} takeover={fulfilling?.takeover ?? false} onClose={() => setFulfilling(null)} />

      <AlertDialog open={cancelling !== null} onOpenChange={(open) => !open && setCancelling(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this online order?</AlertDialogTitle>
            <AlertDialogDescription>
              The customer is told it was cancelled. A paid order is refunded, or flagged for a manual refund.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep order</AlertDialogCancel>
            <AlertDialogAction onClick={() => cancelling && void actions.cancel(cancelling)}>Cancel order</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
