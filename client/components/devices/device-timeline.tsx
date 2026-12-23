"use client";

import { useQuery } from "@tanstack/react-query";
import { getUnitTimeline } from "@/lib/db/queries/inventory-units-timeline";
import { formatDateSafe } from "@/lib/utils/date-utils";

export function DeviceTimeline({ unitId }: { unitId: string }) {
  const { data: events = [] } = useQuery({
    queryKey: ["inventory_units", "timeline", unitId],
    queryFn: () => getUnitTimeline(unitId),
    meta: { tables: ["inventory_units", "stock_movements"] },
  });

  return (
    <ol className="mt-2 space-y-1 border-l pl-3 text-xs">
      {events.map((e, i) => (
        <li key={i}>
          <span className="text-muted-foreground">{formatDateSafe(e.at ?? "", "dd/MM/yyyy HH:mm", "")}</span> {e.label}
          {e.quantity !== undefined ? ` (${e.quantity > 0 ? "+" : ""}${e.quantity})` : ""}
        </li>
      ))}
    </ol>
  );
}
