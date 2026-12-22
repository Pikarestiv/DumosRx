"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useOnlineOrdersAccess } from "@/lib/hooks/use-online-orders";
import { findLocalPhantoms, repairPhantomSale } from "@/lib/online-orders/phantom-repair";
import type { DuplicateSaleEntry } from "@/lib/api/client-online-orders";

const shortCode = (id: string) => id.replace(/-/g, "").slice(0, 8).toUpperCase();

// Blocking banner, not a modal: the till keeps selling while a manager removes the cloud-blocked duplicate.
export function PhantomSaleBanner() {
  const { storeId, isOnline, allowed } = useOnlineOrdersAccess();
  const canRepair = useHasPermission("void_refund_sales");
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<DuplicateSaleEntry | null>(null);
  const [working, setWorking] = useState(false);
  const queryKey = ["online_orders", "phantoms", storeId] as const;
  const { data: phantoms = [] } = useQuery({
    queryKey,
    queryFn: () => findLocalPhantoms(storeId as string),
    enabled: allowed && isOnline && Boolean(storeId),
    networkMode: "always",
    refetchInterval: 5 * 60_000,
    retry: false,
  });

  if (phantoms.length === 0) return null;

  const repair = async () => {
    if (!target || !storeId) return;
    setWorking(true);
    const outcome = await repairPhantomSale(target.sale_id, storeId);
    setWorking(false);
    setTarget(null);
    if (outcome.ok) toast.success("The duplicate sale was removed from this till.");
    else toast.error(outcome.message);
    void queryClient.invalidateQueries({ queryKey });
  };

  return (
    <div role="alert" className="mx-4 mt-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      {phantoms.map((p) => (
        <div key={p.sale_id} className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            This till has a sale for online order #{shortCode(p.online_order_id)} that was already fulfilled on another till. The cloud blocked it. A manager must remove it from this till.
          </p>
          {canRepair && (
            <Button size="sm" variant="outline" disabled={!isOnline} onClick={() => setTarget(p)}>Remove from this till</Button>
          )}
        </div>
      ))}
      <AlertDialog open={target !== null} onOpenChange={(open) => !open && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the duplicate sale from this till?</AlertDialogTitle>
            <AlertDialogDescription>
              The cloud confirmed this sale is a duplicate it never accepted. Removing it takes its revenue out of this till&apos;s books and puts its stock back. The real sale stays.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={working}>Keep for now</AlertDialogCancel>
            <AlertDialogAction disabled={working} onClick={() => void repair()}>Remove duplicate</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
