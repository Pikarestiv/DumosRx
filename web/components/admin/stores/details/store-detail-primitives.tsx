"use client";

import { createContext, useContext, type ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";

interface DetailCardProps {
  title: string;
  icon: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function DetailCard({ title, icon, action, children, className }: DetailCardProps) {
  return (
    <Card className={`border border-slate-200 dark:border-slate-800 shadow-sm bg-white dark:bg-slate-900 ${className ?? ""}`}>
      <CardContent className="p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
              {icon}
            </div>
            <h2 className="text-sm font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
              {title}
            </h2>
          </div>
          {action}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

export const COLUMN_LABEL =
  "text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400";

export const FIGURE_CELL = "text-right tabular-nums";

export function signedCount(value: number): string {
  return `${value > 0 ? "+" : ""}${value.toLocaleString()}`;
}

export function formatDeviceVersion(
  appVersion?: string | null,
  buildSha?: string | null,
): string | null {
  const cleanApp = appVersion?.trim();
  const cleanSha = buildSha?.trim();
  const shortSha = cleanSha ? (cleanSha.length > 8 ? cleanSha.slice(0, 8) : cleanSha) : null;

  const parts = [
    cleanApp ? `v${cleanApp}` : null,
    shortSha,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(" · ") : null;
}

const LatestBuildShaContext = createContext<string | null | undefined>(undefined);
export const LatestBuildShaProvider = LatestBuildShaContext.Provider;
export const useLatestBuildSha = () => useContext(LatestBuildShaContext);

export function DeviceVersionBadge({
  appVersion,
  buildSha,
  latestBuildSha,
}: {
  appVersion?: string | null;
  buildSha?: string | null;
  latestBuildSha?: string | null;
}) {
  const contextSha = useContext(LatestBuildShaContext);
  const targetSha = (latestBuildSha !== undefined ? latestBuildSha : contextSha)?.trim()?.slice(0, 8);
  const formatted = formatDeviceVersion(appVersion, buildSha);
  if (!formatted) return null;

  const deviceSha = buildSha?.trim();
  const shortDeviceSha = deviceSha && deviceSha.length > 8 ? deviceSha.slice(0, 8) : deviceSha;
  const isUpToDate = Boolean(
    targetSha &&
      targetSha !== "local" &&
      shortDeviceSha &&
      shortDeviceSha !== "local" &&
      shortDeviceSha.toLowerCase() === targetSha.toLowerCase()
  );
  const isOutdated = Boolean(
    targetSha &&
      targetSha !== "local" &&
      shortDeviceSha &&
      shortDeviceSha !== "local" &&
      shortDeviceSha.toLowerCase() !== targetSha.toLowerCase()
  );

  let statusClass = "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-transparent";
  let dotClass: string | null = null;
  let statusTitle = `App: ${appVersion?.trim() || "unknown"} | Build: ${buildSha?.trim() || "unknown"}`;

  if (isUpToDate) {
    statusClass = "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800";
    dotClass = "bg-emerald-500";
    statusTitle = `Up to date (Build: ${shortDeviceSha})`;
  } else if (isOutdated) {
    statusClass = "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800";
    dotClass = "bg-amber-500";
    statusTitle = `Update pending (device: ${shortDeviceSha}, latest: ${targetSha})`;
  }

  return (
    <span
      title={statusTitle}
      className={`inline-flex items-center gap-1 shrink-0 font-mono text-[9px] font-semibold px-1 py-0.5 rounded border ${statusClass}`}
    >
      {dotClass && <span className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`} />}
      {formatted}
    </span>
  );
}

export function DeviceIdentity({
  label,
  deviceId,
  appVersion,
  buildSha,
  latestBuildSha,
}: {
  label: string | null | undefined;
  deviceId: string;
  appVersion?: string | null;
  buildSha?: string | null;
  latestBuildSha?: string | null;
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5">
        <p className="truncate text-sm font-bold text-foreground">{label ?? "Unnamed device"}</p>
        <DeviceVersionBadge
          appVersion={appVersion}
          buildSha={buildSha}
          latestBuildSha={latestBuildSha}
        />
      </div>
      <p className="truncate font-mono text-xs text-muted-foreground">{deviceId}</p>
    </div>
  );
}

interface FieldProps {
  label: string;
  value: ReactNode;
  mono?: boolean;
}

export function Field({ label, value, mono }: FieldProps) {
  return (
    <div className="min-w-0">
      <p className={COLUMN_LABEL}>{label}</p>
      <p
        className={`text-sm font-bold text-slate-900 dark:text-slate-100 break-words ${
          mono ? "font-mono text-xs" : ""
        }`}
      >
        {value === null || value === undefined || value === "" ? "—" : value}
      </p>
    </div>
  );
}

export function DeviceIdValue({
  deviceId,
  deviceLabel,
}: {
  deviceId: string | null;
  deviceLabel: string | null;
}) {
  if (!deviceId) return null;

  return (
    <>
      {deviceId}
      {deviceLabel && (
        <span className="block font-sans text-xs font-medium text-muted-foreground">
          {deviceLabel}
        </span>
      )}
    </>
  );
}
