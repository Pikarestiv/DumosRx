"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/lib/context/auth-context";
import { registerUnits, UnitRegistrationError, type UnitEntry, type UnitEntryProblem, type UnitTracking } from "@/lib/db/queries/inventory-units-register";
import { sync } from "@/lib/db/sync-engine";
import { findAtOtherBranches } from "@/lib/units/branch-lookup";

const PROBLEM_TEXT: Record<UnitEntryProblem["reason"], string> = {
  missing_identifier: "No number",
  same_imei_twice: "IMEI 1 and IMEI 2 are the same",
  live_here: "Already in stock on this till",
  duplicate_in_list: "Entered twice",
  check_digit: "Check digit doesn't match; tick 'I've checked these numbers' if it's right",
  capacity: "More devices than this batch has in stock",
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productId: string;
  tracking: UnitTracking;
  batches: { id: string; batch_number?: string | null }[];
  onRegistered: () => void;
}

export function parseDeviceLines(text: string, tracking: UnitTracking, dualImei: boolean): UnitEntry[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (tracking === "serial") return lines.map((serial_number) => ({ serial_number }));
  if (!dualImei) return lines.map((imei_1) => ({ imei_1 }));
  const entries: UnitEntry[] = [];
  for (let i = 0; i < lines.length; i += 2) entries.push({ imei_1: lines[i], imei_2: lines[i + 1] ?? null });
  return entries;
}

export function RegisterDevicesDialog({ open, onOpenChange, productId, tracking, batches, onRegistered }: Props) {
  const { user } = useAuth();
  const [batchId, setBatchId] = useState(batches[0]?.id ?? "");
  const [text, setText] = useState("");
  const [dualImei, setDualImei] = useState(false);
  const [checked, setChecked] = useState(false);
  const [problems, setProblems] = useState<UnitEntryProblem[]>([]);
  const [elsewhereRows, setElsewhereRows] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const entries = parseDeviceLines(text, tracking, dualImei).map((e) => ({ ...e, checkDigitConfirmed: checked }));

  const save = async () => {
    const elsewhere = await findAtOtherBranches(entries);
    setNote(elsewhere.skipped ? "Couldn't check your other branches; the cloud checks again when this till syncs." : null);
    if (elsewhere.matches.length > 0) {
      setElsewhereRows(elsewhere.matches.map((m) => `Line ${m.index + 1}: in stock at ${m.storeName}. Transfer it instead.`));
      return;
    }
    setElsewhereRows([]);
    try {
      await registerUnits({ productId, batchId, tracking, entries, registeredVia: "stock", registeredBy: user?.id ?? null });
      toast.success(navigator.onLine ? "Devices saved. They can be sold once the cloud check finishes." : "Devices saved. They can be sold after this till syncs.");
      setText("");
      setProblems([]);
      onRegistered();
      onOpenChange(false);
      if (navigator.onLine) void sync(true).catch(() => undefined);
    } catch (error) {
      if (error instanceof UnitRegistrationError) setProblems(error.problems);
      else toast.error(error instanceof Error ? error.message : "Could not register the devices");
    }
  };

  return (
    <ResponsiveModal open={open} onOpenChange={onOpenChange} title={<>Register devices</>} className="max-w-lg">
      <div className="space-y-3 text-sm">
        {batches.length > 1 && (
          <label className="flex flex-col gap-1">
            <span className="font-medium">Batch</span>
            <select className="h-10 rounded-xl border bg-background px-3" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
              {batches.map((b) => <option key={b.id} value={b.id}>{b.batch_number || "Unnamed batch"}</option>)}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="font-medium">{tracking === "imei" ? "Scan or paste IMEIs, one per line" : "Scan or paste serial numbers, one per line"}</span>
          <Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} className="font-mono" aria-label="Device numbers" />
        </label>
        {tracking === "imei" && (
          <label className="flex items-center justify-between gap-3">
            <span>Two IMEIs per device (dual SIM): the second line is IMEI 2</span>
            <Switch checked={dualImei} onCheckedChange={setDualImei} aria-label="Two IMEIs per device" />
          </label>
        )}
        <label className="flex items-center gap-2">
          <Checkbox checked={checked} onCheckedChange={(on) => setChecked(on === true)} />
          <span>I&apos;ve checked these numbers</span>
        </label>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
        {elsewhereRows.length > 0 && (
          <ul className="rounded-xl border border-amber-300 p-3" role="alert">{elsewhereRows.map((r) => <li key={r}>{r}</li>)}</ul>
        )}
        {problems.length > 0 && (
          <ul className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" role="alert">
            {problems.map((p, i) => <li key={i}>Line {p.index + 1}: {PROBLEM_TEXT[p.reason]}</li>)}
          </ul>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={entries.length === 0 || !batchId} onClick={() => void save()}>Register {entries.length || ""}</Button>
        </div>
      </div>
    </ResponsiveModal>
  );
}
