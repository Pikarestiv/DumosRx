"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/api/client";
import type { UnitConflict } from "@/lib/api/client-units";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { deviceIdentifier } from "@/lib/units/device-labels";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { readApiFailure } from "@/lib/online-orders/claim-messages";

const code = (id: string | null) => (id ?? "").replace(/-/g, "").slice(0, 8).toUpperCase();

// A device held for an online order that a till sold first (DEC-026). Picking another device for the order closes it; a manager can also close it with a note.
export function ReservationIncidents({ incidents, onDone }: { incidents: UnitConflict[]; onDone: () => void }) {
  const canClose = useHasPermission(["manage_online_store", "adjust_stock_counts"]);
  const [note, setNote] = useState<Record<string, string>>({});
  if (incidents.length === 0) return null;

  return (
    <div className="space-y-2">
      {incidents.map((c) => (
        <div key={c.id} className="space-y-2 rounded-2xl border border-destructive/30 p-3 text-sm">
          <p className="font-medium">
            {c.holder ? deviceIdentifier(c.holder) : "A device"} was held for online order #{code(c.value)} but sold at the till on {formatDateSafe(c.detected_at, "dd/MM/yyyy HH:mm", "")}.
          </p>
          <p className="text-xs text-muted-foreground">Both sales stay recorded. Pick another device when fulfilling the order, which closes this, or close it here once it&apos;s handled.</p>
          {canClose && (
            <span className="flex gap-2">
              <Input placeholder="What was done" value={note[c.id] ?? ""} onChange={(e) => setNote((n) => ({ ...n, [c.id]: e.target.value }))} aria-label="What was done about the order" />
              <Button size="sm" disabled={(note[c.id] ?? "").trim().length < 3}
                onClick={() => void apiClient.acknowledgeReservationConflict(c.id, note[c.id]).then(() => { toast.success("Closed"); onDone(); }, (e: unknown) => toast.error(readApiFailure(e).message))}>
                Close
              </Button>
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
