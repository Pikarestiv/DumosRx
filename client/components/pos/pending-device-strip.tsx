"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sync } from "@/lib/db/sync-engine";
import { getUnitStates, type UnitState } from "@/lib/db/queries/inventory-units-state";
import { usePendingDevices } from "@/lib/store/use-pending-devices";
import { deviceIdentifier } from "@/lib/units/device-labels";
import type { CartItem } from "@/lib/hooks/use-pos-cart";

export const CLOUD_CHECK_TIMEOUT_MS = 20_000;
const POLL_MS = 2_000;

interface Props {
  cart: CartItem[];
  removeFromCart: (lineId: string) => void;
}

// The till keeps working while a newly identified device is checked; after 20 s (or offline) staff retry, remove the line, or hold the sale.
export function PendingDeviceStrip({ cart, removeFromCart }: Props) {
  const unitIds = useMemo(() => cart.flatMap((l) => l.unit_picks?.map((p) => p.id) ?? []), [cart]);
  const [states, setStates] = useState<UnitState[]>([]);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const setLabels = usePendingDevices((s) => s.setLabels);
  const pending = states.filter((s) => s.identity !== "verified");

  useEffect(() => {
    let live = true;
    const tick = async () => {
      const next = unitIds.length ? await getUnitStates(unitIds) : [];
      if (!live) return;
      setStates(next);
      setNow(Date.now());
    };
    void tick();
    const timer = setInterval(() => void tick(), POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [unitIds]);

  const pendingKey = pending.map((p) => p.id).join(",");
  useEffect(() => {
    setLabels(pending.map(deviceIdentifier));
    if (pendingKey && navigator.onLine) void sync(true).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one check per newly pending set
  }, [pendingKey, setLabels]);
  useEffect(() => () => setLabels([]), [setLabels]);

  if (pending.length === 0) return null;
  const timedOut = !navigator.onLine || now - startedAt > CLOUD_CHECK_TIMEOUT_MS;
  const conflicted = pending.filter((p) => p.identity === "conflict");
  const lineOf = (unitId: string) => cart.find((l) => l.unit_picks?.some((p) => p.id === unitId));

  return (
    <div role="status" className="mx-4 mt-3 space-y-2 rounded-2xl border border-slate-200 bg-white p-3 text-sm shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {conflicted.map((u) => (
        <p key={u.id} className="text-amber-700 dark:text-amber-300">{deviceIdentifier(u)} is already recorded. A manager must review it; remove it from the cart to take payment.</p>
      ))}
      {pending.filter((u) => u.identity === "pending").map((u) => (
        <div key={u.id} className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            {timedOut ? <WifiOff className="h-4 w-4" /> : <Loader2 className="h-4 w-4 animate-spin" />}
            {timedOut ? `Couldn't check ${deviceIdentifier(u)} with the cloud.` : `Checking ${deviceIdentifier(u)} with the cloud…`}
          </span>
          {timedOut && (
            <span className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => { setStartedAt(Date.now()); void sync(true).catch(() => undefined); }}>Retry</Button>
              <Button size="sm" variant="outline" onClick={() => { const line = lineOf(u.id); if (line) removeFromCart(line.id); }}>Remove line</Button>
            </span>
          )}
        </div>
      ))}
      {timedOut && <p className="text-xs text-muted-foreground">Or hold the sale and recall it once the device is checked. It stays registered and checks at the next sync.</p>}
    </div>
  );
}
