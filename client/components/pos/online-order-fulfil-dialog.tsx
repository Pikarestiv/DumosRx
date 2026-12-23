"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle, Loader2, WifiOff } from "lucide-react";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { useStore } from "@/lib/context/store-context";
import { useStockVisibility } from "@/lib/hooks/use-stock-visibility";
import { useUppercaseDisplayClass } from "@/lib/hooks/use-uppercase-display";
import { useOnlineOrderFulfilment } from "@/lib/hooks/use-online-order-fulfilment";
import { UNKNOWN_RESULT_MESSAGE } from "@/lib/online-orders/claim-messages";
import { describeStockGap } from "@/lib/online-orders/stock-gaps";
import type { OnlineOrder } from "@/lib/types/online-order";
import type { OnlineOrderUnitPick } from "@/lib/online-orders/sale-plan";
import { useAuth } from "@/lib/context/auth-context";
import { OnlineOrderDevicePicks } from "./online-order-device-picks";

interface Props {
  order: OnlineOrder | null;
  takeover: boolean;
  onClose: () => void;
}

const RECLAIMABLE = new Set(["claim_expired", "claim_hold_limit", "claim_lost"]);

export function OnlineOrderFulfilDialog({ order, takeover, onClose }: Props) {
  const { phase, start, confirm, close, retryUnknown, allocate } = useOnlineOrderFulfilment(order);
  const { storeProfile } = useStore();
  const { canSeeQuantities } = useStockVisibility();
  const capsClass = useUppercaseDisplayClass();
  const startedFor = useRef<string | null>(null);
  const { user } = useAuth();
  const [picks, setPicks] = useState<Record<string, (OnlineOrderUnitPick & { label: string })[]>>({});

  useEffect(() => {
    if (order && startedFor.current !== order.id) {
      startedFor.current = order.id;
      void start(takeover);
    }
    if (!order) startedFor.current = null;
  }, [order, takeover, start]);

  useEffect(() => {
    if (phase.name === "done") {
      toast.success("Order fulfilled and recorded on this till");
      close();
      onClose();
    }
  }, [phase.name, close, onClose]);

  const holdDevices = async (next: typeof picks) => {
    const plain = Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v.map(({ label: _l, ...p }) => p)]));
    const result = await allocate(plain);
    if (result.ok) setPicks(next);
    else toast.error(result.message);
  };

  const dismiss = () => {
    setPicks({});
    close();
    onClose();
  };

  const held = phase.name === "held" ? phase : null;
  const deviceLines = held && order ? order.items.filter((i) => held.deviceLineIds.includes(i.id)) : [];
  const devicesComplete = deviceLines.every((l) => (picks[l.id]?.length ?? 0) === Number(l.quantity));
  const unitPicks = Object.fromEntries(Object.entries(picks).map(([k, v]) => [k, v.map(({ label: _l, ...p }) => p)]));
  const holdEnds = held ? formatDateSafe(new Date(held.claim.holdEndsAt).toISOString(), "HH:mm", "") : "";

  return (
    <ResponsiveModal open={order !== null} onOpenChange={(open) => !open && dismiss()} title={<>Fulfil online order</>} className="max-w-lg">
      <div className="space-y-4 text-sm">
        {order && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3">
            <p className="font-semibold">{order.customer_name}</p>
            <p className="text-muted-foreground">{formatCurrency(Number(order.total_amount), storeProfile?.currency)}</p>
          </div>
        )}

        {(phase.name === "claiming" || phase.name === "completing") && (
          <p className="flex items-center gap-2 text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" />
            {phase.name === "claiming" ? "Holding this order for you…" : "Confirming with the server…"}
          </p>
        )}

        {held && (
          <>
            <p className="text-muted-foreground" role="status">
              This order is held for you. Hand over the goods, then confirm. Nothing is recorded until the server confirms.
            </p>
            {held.gaps.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                <p className="font-medium">Not enough sellable stock for this order</p>
                <p className="text-xs mt-1">Fulfilling anyway records the shortfall as an oversell, so stock and profit figures show it. Check the shelf first if you can.</p>
                <ul className="mt-2 space-y-1">
                  {held.gaps.map((gap) => <li key={gap.productId} className={capsClass}>{describeStockGap(gap, canSeeQuantities)}</li>)}
                </ul>
              </div>
            )}
            {deviceLines.length > 0 && storeProfile?.id && (
              <OnlineOrderDevicePicks lines={deviceLines} storeId={storeProfile.id} packerId={user?.id ?? null} picks={picks} onChange={(next) => void holdDevices(next)} />
            )}
            {held.connectionLost && (
              <p className="flex items-start gap-2 text-destructive" role="alert">
                <WifiOff className="h-4 w-4 mt-0.5 shrink-0" />
                Connection lost. Your hold ends at {holdEnds}. Nothing has been recorded.
              </p>
            )}
            {held.lapsed && !held.connectionLost && (
              <p className="text-destructive" role="alert">Your hold on this order lapsed. Nothing has been recorded.</p>
            )}
          </>
        )}

        {phase.name === "unknown" && (
          <p className="flex items-start gap-2 text-amber-700 dark:text-amber-300" role="alert">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            {UNKNOWN_RESULT_MESSAGE}
          </p>
        )}

        {phase.name === "refused" && <p className="text-destructive" role="alert">{phase.message}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={dismiss}>Close</Button>
          {held && (
            <Button
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              disabled={held.lapsed || held.connectionLost || !devicesComplete}
              onClick={() => void confirm(deviceLines.length ? unitPicks : undefined).catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Could not record the devices"))}
            >
              <CheckCircle className="mr-2 h-4 w-4" />
              {held.gaps.length > 0 ? "Fulfil anyway" : "Confirm fulfilment"}
            </Button>
          )}
          {held?.lapsed && <Button onClick={() => void start()}>Claim again</Button>}
          {phase.name === "unknown" && <Button onClick={() => void retryUnknown()}>Check again</Button>}
          {phase.name === "refused" && phase.code && RECLAIMABLE.has(phase.code) && (
            <Button onClick={() => void start()}>Claim again</Button>
          )}
        </div>
      </div>
    </ResponsiveModal>
  );
}
