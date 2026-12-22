"use client";

import { useState } from "react";
import { CheckCircle, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { groupParentAndChildLines } from "@/lib/utils/sale-lines-hierarchy";
import { holderMessage } from "@/lib/online-orders/claim-messages";
import type { OnlineOrder } from "@/lib/types/online-order";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface OnlineOrderCardPermissions {
  canManage: boolean;
  canCancel: boolean;
}

interface Props {
  order: OnlineOrder;
  currency?: string;
  capsClass: string;
  highlighted: boolean;
  isOnline: boolean;
  busyAction: string | null;
  permissions: OnlineOrderCardPermissions;
  onFulfil: (order: OnlineOrder, takeover: boolean) => void;
  onMarkReady: (order: OnlineOrder) => void;
  onCancel: (order: OnlineOrder) => void;
  onRecover: (order: OnlineOrder) => void;
}

function SaleStateNote({ order, canManage, isOnline, busy, onRecover }: { order: OnlineOrder; canManage: boolean; isOnline: boolean; busy: boolean; onRecover: () => void }) {
  const [now] = useState(() => Date.now());
  if (order.order_status !== "fulfilled" || order.sale_state !== "orphaned") return null;
  if (!order.has_snapshot) {
    const old = order.fulfilled_at && now - Date.parse(order.fulfilled_at) > DAY_MS;
    return (
      <p className="text-xs text-muted-foreground">
        {old ? "Fulfilled on an older app. Ring the sale at POS if that till is lost." : "Fulfilled on an older app; its sale arrives when that till syncs."}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-2">
      <p className="text-xs text-destructive">
        Sale not recorded: fulfilled on {order.fulfilled_device_label ?? "Unnamed device"} but its sale never reached the cloud.
      </p>
      {canManage ? (
        <Button size="sm" variant="outline" disabled={!isOnline || busy} onClick={onRecover} title={isOnline ? undefined : "Needs an internet connection"}>
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Recover
        </Button>
      ) : (
        <span className="text-xs text-muted-foreground">Ask a manager</span>
      )}
    </div>
  );
}

export function OnlineOrderCard({ order, currency, capsClass, highlighted, isOnline, busyAction, permissions, onFulfil, onMarkReady, onCancel, onRecover }: Props) {
  const pending = order.order_status === "pending";
  const heldElsewhere = pending && order.claim_live;
  const lines = groupParentAndChildLines(order.items, (i) => i.id, (i) => i.parent_line_id);

  return (
    <div className={`rounded-3xl border p-4 space-y-3 bg-white dark:bg-slate-900 shadow-sm ${highlighted ? "border-primary ring-2 ring-primary/30" : "border-slate-200 dark:border-slate-800"}`}>
      <div className="flex justify-between items-start gap-3">
        <div>
          <h3 className="font-semibold text-lg">{order.customer_name}</h3>
          <p className="text-sm text-muted-foreground">
            {order.customer_phone}
            {order.customer_email ? ` • ${order.customer_email}` : ""} • {order.fulfilment_method === "delivery" ? `Delivery: ${order.customer_address ?? ""}` : order.customer_address || "In-store pickup"}
          </p>
          <p className="text-xs text-muted-foreground mt-1">{formatDateSafe(order.created_at, "dd/MM/yyyy HH:mm", "")}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <Badge variant={order.order_status === "fulfilled" ? "default" : "secondary"}>{order.order_status.toUpperCase()}</Badge>
          {pending && order.ready_at ? <Badge className="text-xs uppercase">Ready</Badge> : null}
          <Badge variant="outline" className="text-xs uppercase">{order.payment_method}</Badge>
        </div>
      </div>

      <div role="table" aria-label="Order items" className="w-full text-sm bg-muted/50 rounded-xl p-3">
        <div role="rowgroup">
          {lines.map((item) => (
            <div key={item.id} role="row" className={`flex items-center gap-2 ${item.parent_line_id ? "pl-5 text-muted-foreground" : ""}`}>
              <div role="cell" className={`py-1 flex-1 ${capsClass}`}>{item.parent_line_id ? "+ " : ""}{item.product?.name || "Unknown Product"}</div>
              <div role="cell" className="py-1 text-right w-[60px] shrink-0">x{item.quantity}</div>
              <div role="cell" className="py-1 text-right w-[100px] shrink-0">{formatCurrency(Number(item.subtotal), currency)}</div>
            </div>
          ))}
          {(order.service_items ?? []).map((line) => (
            <div key={line.id} role="row" className="flex items-center gap-2">
              <div role="cell" className={`py-1 flex-1 ${capsClass}`}>{line.service?.name || "Service"} <Badge variant="outline" className="ml-1 text-[10px] uppercase">Booking</Badge></div>
              <div role="cell" className="py-1 text-right w-[60px] shrink-0">x{line.quantity}</div>
              <div role="cell" className="py-1 text-right w-[100px] shrink-0">{formatCurrency(Number(line.subtotal), currency)}</div>
            </div>
          ))}
        </div>
        <div role="rowgroup">
          <div role="row" className="flex items-center gap-2 border-t font-semibold">
            <div role="cell" className="py-2 flex-1">Total</div>
            <div role="cell" className="py-2 text-right w-[100px] shrink-0 text-emerald-600">{formatCurrency(Number(order.total_amount), currency)}</div>
          </div>
        </div>
      </div>

      <SaleStateNote order={order} canManage={permissions.canManage} isOnline={isOnline} busy={busyAction === "recover"} onRecover={() => onRecover(order)} />

      {heldElsewhere && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          {holderMessage({ user_name: order.claimed_by_name ?? null, device_label: order.claimed_device_label ?? "Unnamed device", expires_at: order.claim_expires_at ?? null })}
        </p>
      )}

      {pending && (
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {permissions.canCancel && (
            <Button variant="ghost" className="text-destructive" disabled={!isOnline || busyAction === "cancel" || Boolean(heldElsewhere)} onClick={() => onCancel(order)}>
              Cancel order
            </Button>
          )}
          {!order.ready_at && (
            <Button variant="outline" onClick={() => onMarkReady(order)} disabled={!isOnline || busyAction === "ready"}>
              {busyAction === "ready" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {order.customer_email ? "Email customer: ready" : "Mark ready"}
            </Button>
          )}
          {heldElsewhere ? (
            permissions.canManage && (
              <Button variant="outline" disabled={!isOnline} onClick={() => onFulfil(order, true)}>Take over</Button>
            )
          ) : (
            <Button className="bg-emerald-600 hover:bg-emerald-700 text-white" disabled={!isOnline} onClick={() => onFulfil(order, false)}
              title={isOnline ? undefined : "Online orders need an internet connection"}>
              <CheckCircle className="mr-2 h-4 w-4" />
              Fulfil &amp; deduct stock
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
