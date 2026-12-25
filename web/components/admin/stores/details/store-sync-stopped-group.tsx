"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useForgetSyncDeviceMutation } from "@/lib/api/admin-hooks-sync";
import { deviceName, plural } from "@/lib/admin/sync-device-cells";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { cn } from "@/lib/utils";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import type { SyncDeviceRow } from "@/lib/types/admin-sync-devices";

export function stoppedWaitingText(device: SyncDeviceRow): string {
  if (!device.waiting) return "Not reported";
  const depth = device.waiting.queue_depth;
  return depth > 0 ? `${plural(depth, "change")} waiting at its last report` : "Nothing waiting";
}

export function removeConfirmText(device: SyncDeviceRow): string {
  const depth = device.waiting?.queue_depth ?? 0;
  if (depth === 0) return "It had nothing waiting when it last reported. It comes back here if it reports again.";
  const at = formatDateSafe(device.waiting?.reported_at ?? device.last_report_at, "dd/MM/yyyy HH:mm", "an unknown time");
  return `When it last reported on ${at}, it still had ${plural(depth, "change")} waiting to send. Removing it here only hides it: those changes stay on the device and send if it connects again. If the device is gone or its browser data was cleared, they are lost.`;
}

export function StoreSyncStoppedGroup({ storeId, stopped, openByDefault }: { storeId: string; stopped: SyncDeviceRow[]; openByDefault: boolean }) {
  const [open, setOpen] = useState(openByDefault);
  const [removing, setRemoving] = useState<SyncDeviceRow | null>(null);
  const role = useAdminAuthStore((state) => state.user?.role);
  const forget = useForgetSyncDeviceMutation(storeId);
  const toggleRef = useRef<HTMLButtonElement>(null);
  if (stopped.length === 0) return null;

  const heading = `${plural(stopped.length, "device")} stopped reporting`;

  return (
    <div className="border-t border-slate-200 dark:border-slate-800">
      <button
        ref={toggleRef}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center justify-between gap-3 bg-slate-50 px-5 py-4 text-left sm:px-6 dark:bg-slate-800/40"
      >
        <span className="text-slate-600 dark:text-slate-400">
          <span className="font-semibold text-slate-900 dark:text-white">{heading}</span>. They aren&apos;t compared above. Send what&apos;s left on them before you remove them.
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <ul aria-label="Stopped reporting" className="divide-y divide-slate-100 dark:divide-slate-800">
          {stopped.map((device) => {
            const waitingText = stoppedWaitingText(device);
            return (
              <li key={device.device_id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:gap-6 sm:px-6">
                <div className="min-w-0 sm:w-72">
                  <p className="truncate font-semibold text-slate-900 dark:text-white">{deviceName(device)}</p>
                  <p className="truncate font-mono text-xs text-slate-500 dark:text-slate-400">{device.device_id}</p>
                </div>
                <p className="text-sm text-slate-600 sm:w-32 dark:text-slate-400" title={formatDateSafe(device.last_report_at, "dd/MM/yyyy HH:mm", "")}>
                  {formatDateSafe(device.last_report_at, "dd/MM/yyyy", "Never")}
                </p>
                <p className={cn("flex-1 text-sm", (device.waiting?.queue_depth ?? 0) > 0 ? "font-medium text-amber-700 dark:text-amber-400" : "text-slate-500 dark:text-slate-400")}>
                  {waitingText}
                </p>
                {checkIsSuperAdmin(role) && (
                  <Button
                    variant="ghost"
                    className="h-11 self-start px-3 font-semibold text-primary sm:self-auto"
                    aria-label={`Remove ${deviceName(device)}`}
                    disabled={forget.isPending}
                    onClick={() => setRemoving(device)}
                  >
                    Remove
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {removing && (
        <ConfirmDialog
          open
          onOpenChange={(next) => !next && setRemoving(null)}
          title={`Remove ${deviceName(removing)} from this list?`}
          description={removeConfirmText(removing)}
          confirmLabel="Remove"
          className={MOBILE_SHEET_DIALOG}
          onConfirm={() =>
            forget.mutate(removing.device_id, {
              onSuccess: () => {
                toggleRef.current?.focus();
                toast.success(`${deviceName(removing)} removed from this list`);
              },
              onError: () => toast.error("Could not remove that device. Try again."),
            })
          }
        />
      )}
    </div>
  );
}
