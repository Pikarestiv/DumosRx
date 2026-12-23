"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { TableCell, TableRow } from "@/components/ui/table";
import type { SaleLineDevice } from "@/lib/db/queries/sale-line-devices";

interface Props {
  devices: SaleLineDevice[];
  unitIds: string[];
  faultyUnitIds: string[];
  onChange: (unitIds: string[], faultyUnitIds: string[]) => void;
}

// Tick each device coming back, and mark the faulty ones; quantity follows the ticks (device-tracking design 6.5).
export function ReturnDeviceTicksRow({ devices, unitIds, faultyUnitIds, onChange }: Props) {
  const back = new Set([...unitIds, ...faultyUnitIds]);
  const toggle = (id: string, on: boolean) =>
    on ? onChange([...unitIds, id], faultyUnitIds) : onChange(unitIds.filter((u) => u !== id), faultyUnitIds.filter((u) => u !== id));
  const setFaulty = (id: string, faulty: boolean) =>
    faulty ? onChange(unitIds.filter((u) => u !== id), [...faultyUnitIds, id]) : onChange([...unitIds, id], faultyUnitIds.filter((u) => u !== id));

  return (
    <TableRow>
      <TableCell colSpan={6} className="pl-10 pt-0">
        <ul className="space-y-1 text-sm">
          {devices.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2">
                <Checkbox checked={back.has(d.id)} disabled={!d.out} onCheckedChange={(on) => toggle(d.id, on === true)} aria-label={`Return ${d.label}`} />
                <span className="font-mono">{d.label}</span>
              </label>
              {!d.out && <span className="text-xs text-muted-foreground">Already returned</span>}
              {back.has(d.id) && (
                <label className="flex items-center gap-1 text-xs">
                  <Checkbox checked={faultyUnitIds.includes(d.id)} onCheckedChange={(on) => setFaulty(d.id, on === true)} aria-label={`${d.label} is faulty`} />
                  Faulty, don&apos;t restock
                </label>
              )}
            </li>
          ))}
        </ul>
      </TableCell>
    </TableRow>
  );
}
