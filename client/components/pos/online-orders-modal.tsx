"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { useOnlineOrdersModal } from "@/lib/store/use-online-orders-modal";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { useAuth } from "@/lib/context/auth-context";
import { apiClient } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Loader2, CheckCircle, PackageOpen } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

import {
  describeStockGap,
  findOnlineOrderStockGaps,
  useFulfillOnlineOrderMutation,
  type OnlineOrderStockGap,
} from "@/lib/hooks/use-fulfill-online-order-mutation";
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
import { formatCurrency } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { useStore } from "@/lib/context/store-context";
import type { OnlineOrder } from "@/lib/types/online-order";
import { useUppercaseDisplayClass } from "@/lib/hooks/use-uppercase-display";
import { useStockVisibility } from "@/lib/hooks/use-stock-visibility";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { groupParentAndChildLines } from "@/lib/utils/sale-lines-hierarchy";

function NoOnlineOrdersFound() {
  return <EmptyState icon={PackageOpen} title="No online orders found" className="py-8" />;
}

export function OnlineOrdersModal() {
  const { isOpen, onClose } = useOnlineOrdersModal();
  const { user } = useAuth();
  const { storeProfile, storeType } = useStore();
  const currencyCode = storeProfile?.currency;
  const capsClass = useUppercaseDisplayClass();
  const { canSeeQuantities } = useStockVisibility();
  const { canSellWithoutStock } = useFeatureGate();
  const {
    data: orders = [],
    isLoading: loading,
    refetch: fetchOrders,
  } = useQuery({
    ...queryKeys.onlineOrders.all(),
    queryFn: async (): Promise<OnlineOrder[]> => {
      const data = await apiClient.getOnlineOrders();
      return data?.orders || [];
    },
    enabled: isOpen,
  });

  const fulfillOrderMutation = useFulfillOnlineOrderMutation();
  const fulfillingId = fulfillOrderMutation.isPending
    ? fulfillOrderMutation.variables?.order.id ?? null
    : null;

  const [pendingOversell, setPendingOversell] = useState<{
    order: OnlineOrder;
    gaps: OnlineOrderStockGap[];
  } | null>(null);
  const [checkingStockFor, setCheckingStockFor] = useState<string | null>(null);
  const [notifyingId, setNotifyingId] = useState<string | null>(null);

  const notifyReady = async (order: OnlineOrder) => {
    setNotifyingId(order.id);
    try {
      const { emailed } = await apiClient.markOnlineOrderReady(order.id);
      toast.success(emailed ? "Customer emailed that their order is ready" : `Marked ready. No customer email, so call ${order.customer_phone ?? "the customer"}.`);
      await fetchOrders();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not mark the order ready");
    } finally {
      setNotifyingId(null);
    }
  };

  const fulfill = (order: OnlineOrder) => {
    fulfillOrderMutation.mutate(
      // A store OWNER's own users.store_id is always null by design (they "have" a store via stores.user_id), so passing it stra…
      // Rationale: docs/CLIENT_COMMENTS.md#line-components-pos-online-orders-modal-tsx-L72
      { order, storeId: user?.store_id ?? storeProfile?.id, cashierId: user?.id, recordShortfallAsOwed: canSellWithoutStock, storeType },
      {
        onSuccess: () => {
          toast.success("Order fulfilled and recorded locally");
          void fetchOrders();
        },
        onError: (e) => {
          console.error(e);
          toast.error(e instanceof Error ? e.message : "Failed to fulfill order");
        },
      },
    );
  };

  const handleFulfill = async (order: OnlineOrder) => {
    if (fulfillOrderMutation.isPending || checkingStockFor) return;
    setCheckingStockFor(order.id);
    try {
      const gaps = await findOnlineOrderStockGaps(order);
      if (gaps.length > 0) {
        setPendingOversell({ order, gaps });
        return;
      }
      fulfill(order);
    } catch (e) {
      console.error(e);
      toast.error("Could not check stock for this order");
    } finally {
      setCheckingStockFor(null);
    }
  };

  const confirmOversell = () => {
    const order = pendingOversell?.order;
    setPendingOversell(null);
    if (order) fulfill(order);
  };

  return (
    <>
    <ResponsiveModal open={isOpen} onOpenChange={onClose} title={<>Online Orders</>}  className="max-w-4xl max-h-[80vh] flex flex-col">
        
        <div className="flex-1 pr-4 overflow-y-auto max-h-[60vh]">
          {loading && (
            <div className="flex justify-center p-8">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          )}
          {!loading && orders.length === 0 && <NoOnlineOrdersFound />}
          {!loading && orders.length > 0 && (
            <div className="space-y-4">
              {orders.map(order => (
                <div key={order.id} className="border rounded-lg p-4 space-y-4 bg-card">
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="font-semibold text-lg">{order.customer_name}</h3>
                      <p className="text-sm text-muted-foreground">
                        {order.customer_phone}
                        {order.customer_email ? ` • ${order.customer_email}` : ""} • {order.fulfilment_method === "delivery" ? `Delivery: ${order.customer_address ?? ""}` : order.customer_address || "In-store pickup"}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">{formatDateSafe(order.created_at, "dd/MM/yyyy HH:mm", "")}</p>
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <Badge variant={order.order_status === 'fulfilled' ? "default" : "secondary"}>
                        {order.order_status.toUpperCase()}
                      </Badge>
                      {order.order_status === "pending" && order.ready_at ? <Badge className="text-xs uppercase">Ready</Badge> : null}
                      <Badge variant="outline" className="text-xs uppercase">
                        {order.payment_method}
                      </Badge>
                    </div>
                  </div>

                  <div className="bg-muted/50 rounded p-3">
                    {/* Div-based table; ARIA roles stand in for real <table> semantics */}
                    <div role="table" aria-label="Order items" className="w-full text-sm">
                      <div role="rowgroup">
                        {groupParentAndChildLines(
                          order.items,
                          (item) => item.id,
                          (item) => item.parent_line_id,
                        ).map((item) => (
                          <div key={item.id} role="row" className={`flex items-center gap-2 ${item.parent_line_id ? "pl-5 text-muted-foreground" : ""}`}>
                            <div role="cell" className={`py-1 flex-1 ${capsClass}`}>
                              {item.parent_line_id ? `+ ${item.product?.name || "Unknown Product"}` : item.product?.name || "Unknown Product"}
                            </div>
                            <div role="cell" className="py-1 text-right w-[60px] shrink-0">x{item.quantity}</div>
                            <div role="cell" className="py-1 text-right w-[100px] shrink-0">{formatCurrency(Number(item.subtotal), currencyCode)}</div>
                          </div>
                        ))}
                        {(order.service_items ?? []).map((line) => (
                          <div key={line.id} role="row" className="flex items-center gap-2">
                            <div role="cell" className={`py-1 flex-1 ${capsClass}`}>
                              {line.service?.name || "Service"} <Badge variant="outline" className="ml-1 text-[10px] uppercase">Booking</Badge>
                            </div>
                            <div role="cell" className="py-1 text-right w-[60px] shrink-0">x{line.quantity}</div>
                            <div role="cell" className="py-1 text-right w-[100px] shrink-0">{formatCurrency(Number(line.subtotal), currencyCode)}</div>
                          </div>
                        ))}
                      </div>
                      <div role="rowgroup">
                        <div role="row" className="flex items-center gap-2 border-t font-semibold">
                          <div role="cell" className="py-2 flex-1">Total</div>
                          <div role="cell" className="py-2 text-right w-[100px] shrink-0 text-emerald-600">{formatCurrency(Number(order.total_amount), currencyCode)}</div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {order.order_status === 'pending' && (
                    <div className="flex justify-end gap-2 pt-2">
                      {!order.ready_at && (
                        <Button
                          variant="outline"
                          onClick={() => void notifyReady(order)}
                          disabled={notifyingId === order.id}
                        >
                          {notifyingId === order.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                          {order.customer_email ? "Email customer: ready" : "Mark ready"}
                        </Button>
                      )}
                      <Button 
                        variant="default" 
                        className="bg-emerald-600 hover:bg-emerald-700 text-white"
                        onClick={() => void handleFulfill(order)}
                        disabled={fulfillingId === order.id || checkingStockFor === order.id}
                      >
                        {fulfillingId === order.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle className="mr-2 h-4 w-4" />}
                        Fulfill & Deduct Stock
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </ResponsiveModal>
      <AlertDialog
        open={pendingOversell !== null}
        onOpenChange={(open) => {
          if (!open) setPendingOversell(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Not enough sellable stock for this order</AlertDialogTitle>
            <AlertDialogDescription>
              These items don&apos;t have enough unexpired stock to cover the order.
              Fulfilling anyway
              records the sale and logs the shortfall as an oversell against the
              product&apos;s most recent batch, so your stock and profit figures will
              show it. Check the shelf first if you can.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {(pendingOversell?.gaps ?? []).map((gap) => (
              <li key={gap.productId} className={capsClass}>
                {describeStockGap(gap, canSeeQuantities)}
              </li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmOversell}>Fulfill anyway</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
