"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { apiClient } from "@/lib/api/client";
import type { RemoteUnit, UnitConflict } from "@/lib/api/client-units";
import { useAuth } from "@/lib/context/auth-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useIsOnline } from "@/lib/hooks/use-online-orders";
import { correctUnitIdentifiers } from "@/lib/db/queries/inventory-units-register";
import { removeUnitRegistration } from "@/lib/db/queries/inventory-units-timeline";
import { getActiveStoreId } from "@/lib/db/core";
import { sync } from "@/lib/db/sync-engine";
import { deviceIdentifier } from "@/lib/units/device-labels";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { readApiFailure } from "@/lib/online-orders/claim-messages";
import { ReservationIncidents } from "./reservation-incidents";

const OVERRIDE_MIN = 20;

function DeviceLine({ title, unit }: { title: string; unit: RemoteUnit | null }) {
  if (!unit) return null;
  return (
    <p className="text-xs">
      <span className="font-medium">{title}:</span> <span className="font-mono">{deviceIdentifier(unit)}</span>, {unit.product_name ?? "product"} at {unit.store_name ?? "another branch"},
      registered {formatDateSafe(unit.registered_at ?? "", "dd/MM/yyyy HH:mm", "")}{unit.live ? "" : " (no longer in stock)"}
    </p>
  );
}

// Device conflicts (device-tracking design 7.5, 7.6). Fixing a number and removing a registration are synced writes that work offline;
// "different devices" and the IMEI exception are cloud decisions and need a connection.
export function DeviceConflictsPanel() {
  const isOnline = useIsOnline();
  const { user, verifyPin } = useAuth();
  const canEdit = useHasPermission("edit_batch_details");
  const canReconcile = useHasPermission("adjust_stock_counts");
  const isOwner = user?.role === "store_owner";
  const queryClient = useQueryClient();
  const [fixing, setFixing] = useState<{ unit: RemoteUnit; value: string } | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const [overriding, setOverriding] = useState<UnitConflict | null>(null);
  const [reason, setReason] = useState("");
  const { data, isError, refetch } = useQuery({
    queryKey: ["inventory_units", "conflicts", getActiveStoreId()],
    queryFn: () => apiClient.getUnitConflicts(),
    enabled: isOnline,
    networkMode: "always",
    retry: false,
  });
  const conflicts = (data?.conflicts ?? []).filter((c) => c.type === "identity");
  const reservations = (data?.conflicts ?? []).filter((c) => c.type === "reservation");
  const here = (u: RemoteUnit | null) => u && u.store_id === getActiveStoreId();

  const done = (message: string) => {
    toast.success(message);
    void sync(true).catch(() => undefined).finally(() => void refetch());
    void queryClient.invalidateQueries({ queryKey: ["inventory_units"] });
  };
  const fail = (error: unknown) => toast.error(readApiFailure(error).message);

  if (!isOnline) return <p className="text-sm text-muted-foreground">Showing this till only. The business-wide conflict list needs an internet connection.</p>;
  if (isError) return <p className="text-sm text-destructive" role="alert">Couldn&apos;t load device conflicts. Try again.</p>;
  if (conflicts.length === 0 && reservations.length === 0) return <p className="text-sm text-muted-foreground">No device numbers are recorded twice.</p>;

  return (
    <div className="space-y-3 text-sm">
      <ReservationIncidents incidents={reservations} onDone={() => void refetch()} />
      {conflicts.map((c) => {
        const challenger = c.conflicting;
        return (
          <div key={c.id} className="space-y-2 rounded-2xl border border-amber-300 p-3">
            <p className="font-medium">{c.kind === "imei" ? "IMEI" : "Serial"} {c.value} is recorded twice</p>
            <DeviceLine title="Held by" unit={c.holder} />
            <DeviceLine title="Under review" unit={challenger} />
            <div className="flex flex-wrap gap-2">
              {canEdit && here(challenger) && challenger && (
                <>
                  <Button size="sm" variant="outline" onClick={() => setFixing({ unit: challenger, value: "" })}>Fix the number</Button>
                  <Button size="sm" variant="outline" onClick={() => void removeUnitRegistration(challenger.id).then(() => done("Registration removed"), fail)}>Remove registration</Button>
                </>
              )}
              {c.kind === "serial" && canReconcile && (
                <span className="flex flex-1 gap-2">
                  <Input placeholder="Why these are different devices" value={note[c.id] ?? ""} onChange={(e) => setNote((n) => ({ ...n, [c.id]: e.target.value }))} aria-label="Reason they are different devices" />
                  <Button size="sm" disabled={(note[c.id] ?? "").trim().length < 3} onClick={() => void apiClient.resolveUnitConflictAsDistinct(c.id, note[c.id]).then(() => done("Recorded as two different devices"), fail)}>Different devices</Button>
                </span>
              )}
              {c.kind === "imei" && isOwner && (
                <Button size="sm" variant="ghost" onClick={() => { setReason(""); setOverriding(c); }}>More: record an IMEI exception</Button>
              )}
            </div>
          </div>
        );
      })}

      {fixing && (
        <div className="space-y-2 rounded-2xl border p-3">
          <p>Correct number for {deviceIdentifier(fixing.unit)}</p>
          <Input className="font-mono" value={fixing.value} onChange={(e) => setFixing({ ...fixing, value: e.target.value })} aria-label="Correct number" />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setFixing(null)}>Cancel</Button>
            <Button size="sm" disabled={!fixing.value.trim()} onClick={() => {
              const tracking = fixing.unit.imei_1 ? "imei" : "serial";
              void correctUnitIdentifiers(fixing.unit.id, tracking === "imei" ? { imei_1: fixing.value } : { serial_number: fixing.value }, tracking)
                .then(() => { setFixing(null); done("Number corrected. The device waits for the cloud check again."); }, fail);
            }}>Save</Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={overriding !== null}
        onOpenChange={(open) => !open && setOverriding(null)}
        title="Record an IMEI exception"
        description={
          <span className="block space-y-2">
            <span className="block">An IMEI identifies one device worldwide. This records two devices sharing one (cloned or grey-market stock), and both become sellable. It is logged with your name and can&apos;t be undone here.</span>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder={`Reason (at least ${OVERRIDE_MIN} characters)`} aria-label="Reason for the IMEI exception" />
          </span>
        }
        confirmLabel="Record exception"
        requirePin
        onConfirm={async (pin) => {
          if (!overriding) return;
          if (reason.trim().length < OVERRIDE_MIN) { toast.error(`Give a reason of at least ${OVERRIDE_MIN} characters.`); return; }
          if (!pin || !(await verifyPin(pin))) { toast.error("That PIN doesn't match."); return; }
          await apiClient.recordImeiException(overriding.id, reason.trim()).then(() => { setOverriding(null); done("IMEI exception recorded"); }, fail);
        }}
      />
    </div>
  );
}
