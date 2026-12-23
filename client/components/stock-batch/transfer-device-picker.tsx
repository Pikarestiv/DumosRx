"use client";

import { useEffect, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { getProductUnits, type UnitState } from "@/lib/db/queries/inventory-units-state";
import { productUnitTracking } from "@/lib/db/queries/inventory-units-register";
import { deviceIdentifier } from "@/lib/units/device-labels";

interface Props {
  productId: string;
  sourceStoreId: string;
  value: string[];
  onChange: (unitIds: string[]) => void;
}

// Unit-tracked products move as exact devices; only devices in stock and checked by the cloud are offered (device-tracking design 6.4).
export function TransferDevicePicker({ productId, sourceStoreId, value, onChange }: Props) {
  const [loaded, setLoaded] = useState<{ key: string; units: UnitState[] | null }>({ key: "", units: null });
  const key = `${productId}|${sourceStoreId}`;
  useEffect(() => {
    if (!productId || !sourceStoreId) return;
    let live = true;
    void (async () => {
      const units = (await productUnitTracking(productId)) ? await getProductUnits(productId, sourceStoreId) : null;
      if (live) setLoaded({ key, units });
    })();
    return () => {
      live = false;
    };
  }, [productId, sourceStoreId, key]);
  const data = loaded.key === key ? loaded.units : null;
  if (!data) return null;
  const movable = data.filter((u) => u.live && u.identity === "verified");

  return (
    <fieldset className="space-y-1 text-sm">
      <legend className="font-medium">Devices to move</legend>
      {movable.length === 0 && <p className="text-muted-foreground">No devices here are ready to move.</p>}
      {movable.map((u) => (
        <label key={u.id} className="flex items-center gap-2">
          <Checkbox checked={value.includes(u.id)} onCheckedChange={(on) => onChange(on ? [...value, u.id] : value.filter((id) => id !== u.id))} />
          <span className="font-mono">{deviceIdentifier(u)}</span>
        </label>
      ))}
    </fieldset>
  );
}
