"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { findUnitsByIdentifier, type UnitState } from "@/lib/db/queries/inventory-units-state";
import { deviceIdentifier } from "@/lib/units/device-labels";
import { DeviceTimeline } from "./device-timeline";

const STATE_LABEL: Record<string, string> = {
  in_stock: "In stock", sold: "Sold", transferred: "Transferred", written_off: "Written off",
  voided: "Registration removed", sold_twice: "Sold twice", over_returned: "Returned more than sold",
};

// Find IMEI / serial (device-tracking design 6.7): works offline on this till's records.
export function DeviceFindPanel() {
  const [value, setValue] = useState("");
  const [results, setResults] = useState<UnitState[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const search = async () => {
    if (!value.trim()) return;
    setResults(await findUnitsByIdentifier(value.trim()));
  };

  return (
    <div className="space-y-3 text-sm">
      <Input
        className="font-mono"
        placeholder="Scan or type an IMEI or serial number"
        aria-label="Find IMEI or serial"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") void search(); }}
      />
      {results?.length === 0 && <p className="text-muted-foreground">No device on this till has that number.</p>}
      <ul className="space-y-2">
        {results?.map((u) => (
          <li key={u.id} className="rounded-xl border p-2">
            <button type="button" className="flex w-full justify-between text-left" onClick={() => setOpen(open === u.id ? null : u.id)}>
              <span className="font-mono">{deviceIdentifier(u)}</span>
              <span className="text-xs text-muted-foreground">
                {STATE_LABEL[u.stock] ?? u.stock}{u.identity === "pending" ? " · Waiting for cloud check" : u.identity === "conflict" ? " · Under review" : ""}
              </span>
            </button>
            {open === u.id && <DeviceTimeline unitId={u.id} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
