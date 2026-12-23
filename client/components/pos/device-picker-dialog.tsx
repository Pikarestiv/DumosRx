"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Smartphone } from "lucide-react";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import { getProductUnits } from "@/lib/db/queries/inventory-units-state";
import { getActiveStoreId } from "@/lib/db/core";
import { useDevicePicker } from "@/lib/store/use-device-picker";
import { deviceBlockReason, deviceIdentifier } from "@/lib/units/device-labels";
import type { AddToCartOptions, CartItem, Product } from "@/lib/hooks/use-pos-cart";

interface Props {
  cart: CartItem[];
  addToCart: (product: Product, options?: AddToCartOptions) => boolean | void;
}

// Picks the exact devices for a unit-tracked product (device-tracking design 6.3 step 1). Scanning a device skips this.
export function DevicePickerDialog({ cart, addToCart }: Props) {
  const { product, close } = useDevicePicker();
  const [chosen, setChosen] = useState<string[]>([]);
  const inCart = new Set(cart.flatMap((line) => line.unit_picks?.map((p) => p.id) ?? []));
  const { data: units = [], isLoading } = useQuery({
    queryKey: ["inventory_units", "picker", product?.id, getActiveStoreId()],
    queryFn: () => getProductUnits(product?.id ?? "", getActiveStoreId()),
    enabled: Boolean(product),
    staleTime: 0,
    gcTime: 0,
    meta: { tables: ["inventory_units", "stock_movements"] },
  });
  const shown = units.filter((u) => u.live || u.identity !== "verified");

  const dismiss = () => {
    setChosen([]);
    close();
  };
  const add = () => {
    if (!product || chosen.length === 0) return;
    addToCart(product, { forceNewInstance: true, quantity: chosen.length, unitPicks: chosen.map((id) => ({ id, pickedBy: "list" as const })) });
    dismiss();
  };

  return (
    <ResponsiveModal open={product !== null} onOpenChange={(open) => !open && dismiss()} title={<>Pick the device</>} className="max-w-lg">
      <div className="space-y-3 text-sm">
        <p className="text-muted-foreground">Scan the device, or tick the ones the customer is taking.</p>
        {isLoading ? (
          <div className="flex justify-center p-6" role="status" aria-label="Loading devices"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : shown.length === 0 ? (
          <EmptyState icon={Smartphone} title="No devices registered" description="Register this product's devices from its details page before selling." className="py-6" />
        ) : (
          <ul className="max-h-[50vh] space-y-1 overflow-y-auto">
            {shown.map((unit) => {
              const blocked = inCart.has(unit.id) ? "Already in the cart" : deviceBlockReason(unit, "list");
              const checked = chosen.includes(unit.id);
              return (
                <li key={unit.id}>
                  <label className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 ${blocked ? "opacity-60" : "cursor-pointer"}`}>
                    <span className="flex items-center gap-3">
                      <Checkbox
                        checked={checked}
                        disabled={Boolean(blocked)}
                        onCheckedChange={(on) => setChosen((prev) => (on ? [...prev, unit.id] : prev.filter((id) => id !== unit.id)))}
                        aria-label={deviceIdentifier(unit)}
                      />
                      <span className="font-mono">{deviceIdentifier(unit)}</span>
                    </span>
                    {blocked && <span className="text-xs text-muted-foreground">{blocked}</span>}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={dismiss}>Cancel</Button>
          <Button disabled={chosen.length === 0} onClick={add}>Add {chosen.length || ""} to cart</Button>
        </div>
      </div>
    </ResponsiveModal>
  );
}
