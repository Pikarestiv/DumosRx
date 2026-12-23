"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { getProductUnits, type UnitState } from "@/lib/db/queries/inventory-units-state";
import { getActiveStoreId } from "@/lib/db/core";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { deviceIdentifier } from "@/lib/units/device-labels";
import type { UnitTracking } from "@/lib/db/queries/inventory-units-register";
import { RegisterDevicesDialog } from "./register-devices-dialog";
import { DeviceAttentionPanel } from "./device-attention-panel";

const CHIP: Record<string, string> = {
  pending: "Waiting for cloud check",
  conflict: "Under review",
  unconfirmed: "Not confirmed at count",
  sold_twice: "Sold twice",
};

function chipFor(u: UnitState): string | null {
  if (u.stock === "sold_twice") return CHIP.sold_twice;
  if (u.identity !== "verified") return CHIP[u.identity];
  if (u.unconfirmed && u.live) return CHIP.unconfirmed;
  return null;
}

interface Props {
  productId: string;
  tracking: UnitTracking;
  batches: { id: string; batch_number?: string | null }[];
}

export function ProductDevicesSection({ productId, tracking, batches }: Props) {
  const canRegister = useHasPermission(["receive_purchase_orders", "adjust_stock_counts", "manage_products"]);
  const canAttribute = useHasPermission("adjust_stock_counts");
  const [registering, setRegistering] = useState(false);
  const { data: units = [], refetch } = useQuery({
    queryKey: ["inventory_units", "product", productId, getActiveStoreId()],
    queryFn: () => getProductUnits(productId, getActiveStoreId()),
    meta: { tables: ["inventory_units", "stock_movements"] },
  });
  const live = units.filter((u) => u.live);
  const attention = units.filter((u) => chipFor(u) !== null);

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="font-serif text-lg font-semibold">Devices</h3>
          <p className="text-xs text-muted-foreground">{live.length} in stock{attention.length ? `, ${attention.length} needing attention` : ""}</p>
        </div>
        {canRegister && batches.length > 0 && <Button size="sm" variant="outline" onClick={() => setRegistering(true)}>Register devices</Button>}
      </div>
      {units.length > 0 && (
        <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto text-sm">
          {units.map((u) => (
            <li key={u.id} className="flex items-center justify-between gap-2 rounded-xl px-2 py-1 odd:bg-slate-50 dark:odd:bg-slate-800/40">
              <span className="font-mono">{deviceIdentifier(u)}</span>
              <span className="text-xs text-muted-foreground">{chipFor(u) ?? (u.live ? "In stock" : u.stock.replace("_", " "))}</span>
            </li>
          ))}
        </ul>
      )}
      {canAttribute && <DeviceAttentionPanel productId={productId} units={units} onChanged={() => void refetch()} />}
      <RegisterDevicesDialog open={registering} onOpenChange={setRegistering} productId={productId} tracking={tracking} batches={batches} onRegistered={() => void refetch()} />
    </section>
  );
}
