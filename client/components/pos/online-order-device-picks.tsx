"use client";

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { findUnitsByIdentifier } from "@/lib/db/queries/inventory-units-state";
import { query } from "@/lib/db/core";
import { getUserPin } from "@/lib/db/queries/auth";
import { pinMatches } from "@/lib/utils/pin-hash";
import { hasPermission } from "@/lib/hooks/use-permissions";
import { deviceBlockReason, deviceIdentifier } from "@/lib/units/device-labels";
import { WEDGE_MAX_KEY_GAP_MS } from "@/lib/hooks/use-barcode-wedge";
import type { OnlineOrderUnitPick } from "@/lib/online-orders/sale-plan";
import type { OnlineOrderItem } from "@/lib/types/online-order";

interface Props {
  lines: OnlineOrderItem[];
  storeId: string;
  packerId: string | null;
  picks: Record<string, (OnlineOrderUnitPick & { label: string })[]>;
  onChange: (picks: Record<string, (OnlineOrderUnitPick & { label: string })[]>) => void;
}

// Scan preferred; a typed number needs a manager who is not the packer to confirm with their PIN (device-tracking design 6.8, C9).
export function OnlineOrderDevicePicks({ lines, storeId, packerId, picks, onChange }: Props) {
  const [value, setValue] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pendingTyped, setPendingTyped] = useState<{ lineId: string; pick: OnlineOrderUnitPick & { label: string } } | null>(null);
  const [managerId, setManagerId] = useState("");
  const [pin, setPin] = useState("");
  const keyTimes = useRef<Record<string, number[]>>({});
  const { data: managers = [] } = useQuery({
    queryKey: ["online-order-confirmers", storeId, packerId],
    queryFn: async () => {
      const users = await query<{ id: string; first_name: string | null; last_name: string | null; role: string; store_id: string | null }>(
        "SELECT id, first_name, last_name, role, store_id FROM users WHERE _deleted = 0 AND (store_id = ? OR role = 'store_owner')",
        [storeId],
      );
      return users.filter((u) => u.id !== packerId && (u.role === "store_owner" || hasPermission(u, null, "manage_online_store")));
    },
    meta: { tables: ["users"] },
  });

  const add = (lineId: string, pick: OnlineOrderUnitPick & { label: string }) =>
    onChange({ ...picks, [lineId]: [...(picks[lineId] ?? []), pick] });

  const submit = async (line: OnlineOrderItem) => {
    const raw = (value[line.id] ?? "").trim();
    const gaps = (keyTimes.current[line.id] ?? []).slice(1).map((t, i) => t - keyTimes.current[line.id][i]);
    const scanned = raw.length >= 4 && gaps.length >= 3 && gaps.every((g) => g <= WEDGE_MAX_KEY_GAP_MS);
    keyTimes.current[line.id] = [];
    setValue((v) => ({ ...v, [line.id]: "" }));
    const unit = (await findUnitsByIdentifier(raw)).find((u) => u.store_id === storeId && u.product_id === line.product_id);
    const already = Object.values(picks).flat().some((p) => p.id === unit?.id);
    const blocked = unit ? deviceBlockReason(unit, scanned ? "scan" : "list") : "Not found for this product here";
    if (!unit || blocked || already) {
      setError(`${raw}: ${already ? "already picked" : blocked}.`);
      return;
    }
    setError(null);
    const pick = { id: unit.id, pickedBy: scanned ? ("scan" as const) : ("typed" as const), label: deviceIdentifier(unit) };
    if (scanned) add(line.id, pick);
    else setPendingTyped({ lineId: line.id, pick });
  };

  const confirmTyped = async () => {
    if (!pendingTyped) return;
    const stored = await getUserPin(managerId);
    if (!stored || !pinMatches(pin, stored)) {
      setError("That PIN doesn't match.");
      return;
    }
    add(pendingTyped.lineId, { ...pendingTyped.pick, confirmedByUserId: managerId });
    setPendingTyped(null);
    setPin("");
    setError(null);
  };

  return (
    <div className="space-y-3">
      {lines.map((line) => {
        const chosen = picks[line.id] ?? [];
        return (
          <div key={line.id} className="rounded-xl border p-3">
            <p className="font-medium">{line.product?.name ?? "Device"}: {chosen.length} of {line.quantity} picked</p>
            <ul className="mt-1 text-xs font-mono">
              {chosen.map((p) => (
                <li key={p.id} className="flex justify-between">
                  <span>{p.label}{p.pickedBy === "typed" ? " (typed, confirmed)" : ""}</span>
                  <button type="button" className="text-destructive" onClick={() => onChange({ ...picks, [line.id]: chosen.filter((c) => c.id !== p.id) })}>Remove</button>
                </li>
              ))}
            </ul>
            {chosen.length < line.quantity && (
              <Input
                className="mt-2 font-mono"
                placeholder="Scan the device, or type its IMEI or serial"
                aria-label={`Device for ${line.product?.name ?? "line"}`}
                value={value[line.id] ?? ""}
                onChange={(e) => setValue((v) => ({ ...v, [line.id]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void submit(line);
                  } else if (e.key.length === 1) {
                    (keyTimes.current[line.id] ??= []).push(Date.now());
                  }
                }}
              />
            )}
          </div>
        );
      })}
      {pendingTyped && (
        <div className="space-y-2 rounded-xl border border-amber-300 p-3" role="group" aria-label="Manager confirmation">
          <p>A typed number needs a manager to confirm {pendingTyped.pick.label}.</p>
          <select className="h-10 w-full rounded-xl border bg-background px-3" value={managerId} onChange={(e) => setManagerId(e.target.value)} aria-label="Confirming manager">
            <option value="">Choose a manager</option>
            {managers.map((m) => <option key={m.id} value={m.id}>{[m.first_name, m.last_name].filter(Boolean).join(" ") || "Manager"}</option>)}
          </select>
          <Input type="password" inputMode="numeric" placeholder="Manager PIN" value={pin} onChange={(e) => setPin(e.target.value)} aria-label="Manager PIN" />
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setPendingTyped(null)}>Cancel</Button>
            <Button size="sm" disabled={!managerId || !pin} onClick={() => void confirmTyped()}>Confirm</Button>
          </div>
        </div>
      )}
      {error && <p className="text-destructive" role="alert">{error}</p>}
    </div>
  );
}
