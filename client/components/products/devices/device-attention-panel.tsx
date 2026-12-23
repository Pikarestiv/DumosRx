"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/lib/context/auth-context";
import { getActiveStoreId } from "@/lib/db/core";
import { attributeShortfall, reassignSale } from "@/lib/db/queries/inventory-units-attribution";
import { openShortfalls, saleExitsOf } from "@/lib/db/queries/inventory-units-attention";
import type { UnitState } from "@/lib/db/queries/inventory-units-state";
import { deviceIdentifier } from "@/lib/units/device-labels";
import { formatDateSafe } from "@/lib/utils/date-utils";

interface Props {
  productId: string;
  units: UnitState[];
  onChanged: () => void;
}

// Units needing attention (device-tracking design 6.6 and 6.11): tick the devices a count found missing, and fix a device recorded as sold twice.
export function DeviceAttentionPanel({ productId, units, onChanged }: Props) {
  const { user } = useAuth();
  const [ticked, setTicked] = useState<string[]>([]);
  const [reassign, setReassign] = useState<Record<string, string>>({});
  const live = units.filter((u) => u.live);
  const soldTwice = units.filter((u) => u.stock === "sold_twice");
  const { data: shortfalls = [], refetch } = useQuery({
    queryKey: ["inventory_units", "shortfalls", productId, getActiveStoreId()],
    queryFn: () => openShortfalls(productId, getActiveStoreId()),
    meta: { tables: ["stock_movements"] },
  });
  const shortfall = shortfalls[0];
  const { data: exits = {} } = useQuery({
    queryKey: ["inventory_units", "exits", soldTwice.map((u) => u.id).join(",")],
    queryFn: async () => Object.fromEntries(await Promise.all(soldTwice.map(async (u) => [u.id, await saleExitsOf(u.id)] as const))),
    enabled: soldTwice.length > 0,
    meta: { tables: ["stock_movements"] },
  });

  const run = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      toast.success(done);
      setTicked([]);
      void refetch();
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save");
    }
  };

  if (!shortfall && soldTwice.length === 0) return null;

  return (
    <div className="mt-3 space-y-3 rounded-2xl border border-amber-300 p-3 text-sm">
      {shortfall && (
        <div className="space-y-2">
          <p className="font-medium">A count on {formatDateSafe(shortfall.movement_date ?? "", "dd/MM/yyyy HH:mm", "")} found {shortfall.remaining} fewer. Which devices are missing?</p>
          <ul className="space-y-1">
            {live.map((u) => (
              <li key={u.id}>
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={ticked.includes(u.id)}
                    disabled={!ticked.includes(u.id) && ticked.length >= shortfall.remaining}
                    onCheckedChange={(on) => setTicked((t) => (on ? [...t, u.id] : t.filter((id) => id !== u.id)))}
                  />
                  <span className="font-mono">{deviceIdentifier(u)}</span>
                </label>
              </li>
            ))}
          </ul>
          <Button size="sm" disabled={ticked.length === 0} onClick={() => void run(() => attributeShortfall(shortfall.id, ticked, user?.id ?? null), "Missing devices recorded")}>
            Mark {ticked.length || ""} as missing
          </Button>
        </div>
      )}
      {soldTwice.map((u) => (
        <div key={u.id} className="space-y-2">
          <p className="font-medium">{deviceIdentifier(u)} was recorded as sold twice. Pick the device the second customer actually got.</p>
          <select
            className="h-10 w-full rounded-xl border bg-background px-3"
            aria-label={`Device actually sold instead of ${deviceIdentifier(u)}`}
            value={reassign[u.id] ?? ""}
            onChange={(e) => setReassign((r) => ({ ...r, [u.id]: e.target.value }))}
          >
            <option value="">Choose a device in stock</option>
            {live.map((d) => <option key={d.id} value={d.id}>{deviceIdentifier(d)}</option>)}
          </select>
          <Button
            size="sm"
            disabled={!reassign[u.id] || (exits[u.id]?.length ?? 0) < 2}
            onClick={() => {
              const latest = exits[u.id]?.[exits[u.id].length - 1];
              if (latest) void run(() => reassignSale(latest.id, u.id, reassign[u.id], user?.id ?? null), "Sale moved to the right device");
            }}
          >
            Reassign the later sale
          </Button>
        </div>
      ))}
    </div>
  );
}
