"use client";

import { Fragment, useState, type ReactNode } from "react";
import { ChevronDown, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useStoreSyncCommands } from "@/lib/api/admin-hooks-sync";
import { useAskDevicesToReport } from "@/hooks/use-ask-devices-to-report";
import { reportAge } from "@/lib/admin/report-age";
import {
  CELL_TONE,
  appCell,
  deviceName,
  recordsCell,
  reportRequestNote,
  stockCell,
  waitingCell,
  type Cell,
} from "@/lib/admin/sync-device-cells";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { cn } from "@/lib/utils";
import type { StoreSyncDevices, SyncDeviceRow } from "@/lib/types/admin-sync-devices";
import { useLatestBuildSha } from "./store-detail-primitives";
import { SectionCard } from "./store-page-primitives";
import { SyncDeviceCompare } from "./sync-device-compare";
import { SyncDeviceMenu } from "./sync-device-menu";

interface DevicesCardProps {
  storeId: string;
  currency: string;
  data?: StoreSyncDevices;
  isLoading: boolean;
  error: unknown;
  stopped?: ReactNode;
}

function isMissingRoute(error: unknown): boolean {
  return (error as { response?: { status?: number } } | null)?.response?.status === 404;
}

function hasComparison(device: SyncDeviceRow): boolean {
  return device.records.tables.length > 0 || device.stock.device_quantity_sum !== undefined || (device.waiting?.stuck_items.length ?? 0) > 0;
}

function CellText({ cell, className }: { cell: Cell; className?: string }) {
  return <span className={cn(CELL_TONE.get(cell.tone), className)}>{cell.text}</span>;
}

function DeviceWho({ device }: { device: SyncDeviceRow }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-semibold text-slate-900 dark:text-white">{deviceName(device)}</p>
      {device.user_name && <p className="truncate text-sm text-slate-500 dark:text-slate-400">{device.user_name}</p>}
      <p className="truncate font-mono text-xs text-slate-500 dark:text-slate-400">{device.device_id}</p>
    </div>
  );
}

function LastReport({ device, note }: { device: SyncDeviceRow; note: string | null }) {
  const age = device.last_report_at ? reportAge(device.last_report_at) : null;
  return (
    <span title={formatDateSafe(device.last_report_at, "dd/MM/yyyy HH:mm", "")}>
      {age?.label ?? "Never"}
      {note && <span className="block text-xs text-slate-500 dark:text-slate-400">{note}</span>}
    </span>
  );
}

function AppVersion({ device }: { device: SyncDeviceRow }) {
  const latest = useLatestBuildSha();
  const cell = appCell(device.app_version, device.build_sha, latest);
  return (
    <span className="tabular-nums" title={device.build_sha ? `Build ${device.build_sha}` : undefined}>
      <CellText cell={cell} />
      {cell.note && <span className="block text-xs text-amber-700 dark:text-amber-400">{cell.note}</span>}
    </span>
  );
}

function CompareToggle({ device, open, onToggle, phone }: { device: SyncDeviceRow; open: boolean; onToggle: () => void; phone?: boolean }) {
  return (
    <Button
      variant="ghost"
      size={phone ? "default" : "icon"}
      aria-expanded={open}
      aria-label={phone ? undefined : `Compare ${deviceName(device)} with the cloud`}
      onClick={onToggle}
      className={phone ? "h-11 px-0 font-semibold text-primary hover:bg-transparent" : "h-9 w-9"}
    >
      {phone && "Compare with the cloud"}
      <ChevronDown className={cn("h-4 w-4 transition-transform", phone && "ml-1", open && "rotate-180")} aria-hidden />
    </Button>
  );
}

const HEAD = "px-3 py-3 text-left text-sm font-semibold text-slate-600 first:pl-5 sm:first:pl-6 dark:text-slate-300";
const CELL = "px-3 py-4 align-middle first:pl-5 sm:first:pl-6";

export function StoreSyncDevicesCard({ storeId, currency, data, isLoading, error, stopped }: DevicesCardProps) {
  const role = useAdminAuthStore((state) => state.user?.role);
  const isSuper = checkIsSuperAdmin(role);
  const { data: commands } = useStoreSyncCommands(storeId, isSuper);
  const { ask, pending } = useAskDevicesToReport(storeId);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const devices = data?.devices ?? [];
  const toggle = (id: string) => setOpen((current) => new Set(current.has(id) ? [...current].filter((x) => x !== id) : [...current, id]));
  const note = (device: SyncDeviceRow) => (isSuper ? reportRequestNote(commands?.commands, device.device_id) : null);

  const askAll = isSuper && devices.length > 0 && (
    <Button variant="outline" className="h-11 w-full rounded-xl font-semibold sm:w-auto dark:border-slate-800" disabled={pending} onClick={() => void ask(devices.map((device) => device.device_id))}>
      <RefreshCw className={cn("mr-2 h-4 w-4", pending && "animate-spin")} aria-hidden />
      Ask all to report
    </Button>
  );

  let body: ReactNode;
  if (error) {
    body = (
      <p className="px-5 py-5 text-slate-600 sm:px-6 dark:text-slate-400">
        {isMissingRoute(error) ? "This server doesn't list devices yet. It needs the latest server update." : "Devices are unavailable for this store right now. Try again later."}
      </p>
    );
  } else if (isLoading && !data) {
    body = <p className="px-5 py-5 text-slate-500 sm:px-6 dark:text-slate-400">Loading devices…</p>;
  } else if (devices.length === 0) {
    body = <p className="px-5 py-5 text-slate-600 sm:px-6 dark:text-slate-400">No device has reported in the last 14 days.</p>;
  } else {
    body = (
      <>
        <div className="hidden overflow-x-auto md:block">
          <table aria-label="Devices" className="w-full">
            <thead className="border-b border-slate-200 dark:border-slate-800">
              <tr>
                {["Device", "Last report", "App", "Waiting to send", "Records", "Stock"].map((label) => (
                  <th key={label} scope="col" className={HEAD}>{label}</th>
                ))}
                <th scope="col" className="w-24 pr-5"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {devices.map((device) => (
                <Fragment key={device.device_id}>
                  <tr>
                    <td className={CELL}><DeviceWho device={device} /></td>
                    <td className={CELL}><LastReport device={device} note={note(device)} /></td>
                    <td className={CELL}><AppVersion device={device} /></td>
                    <td className={CELL}><CellText cell={waitingCell(device.waiting)} /></td>
                    <td className={CELL}><CellText cell={recordsCell(device.records)} /></td>
                    <td className={CELL}><CellText cell={stockCell(device.stock)} /></td>
                    <td className="py-4 pr-5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {hasComparison(device) && <CompareToggle device={device} open={open.has(device.device_id)} onToggle={() => toggle(device.device_id)} />}
                        {isSuper && <SyncDeviceMenu storeId={storeId} device={device} />}
                      </div>
                    </td>
                  </tr>
                  {open.has(device.device_id) && (
                    <tr>
                      <td colSpan={7} className="px-5 pb-5 sm:px-6"><SyncDeviceCompare storeId={storeId} device={device} currency={currency} /></td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <ul aria-label="Devices" className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
          {devices.map((device) => (
            <li key={device.device_id} className="px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <DeviceWho device={device} />
                {isSuper && <SyncDeviceMenu storeId={storeId} device={device} />}
              </div>
              <dl className="mt-3 space-y-1.5 text-sm">
                {[
                  ["Last report", <LastReport key="r" device={device} note={note(device)} />],
                  ["App", <AppVersion key="a" device={device} />],
                  ["Waiting to send", <CellText key="w" cell={waitingCell(device.waiting)} />],
                  ["Records", <CellText key="c" cell={recordsCell(device.records)} />],
                  ["Stock", <CellText key="s" cell={stockCell(device.stock)} />],
                ].map(([label, value]) => (
                  <div key={label as string} className="flex justify-between gap-3">
                    <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
                    <dd className="text-right">{value}</dd>
                  </div>
                ))}
              </dl>
              {hasComparison(device) && <CompareToggle phone device={device} open={open.has(device.device_id)} onToggle={() => toggle(device.device_id)} />}
              {open.has(device.device_id) && <SyncDeviceCompare storeId={storeId} device={device} currency={currency} />}
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <SectionCard title="Devices" description="Each device is compared with the cloud at the moment it reports." action={askAll || undefined}>
      {body}
      {stopped}
    </SectionCard>
  );
}
