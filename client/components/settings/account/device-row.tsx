"use client";

import { Monitor, Smartphone } from "lucide-react";
import { RowActions } from "@/components/settings/shared/row-actions";
import type { Session } from "@/lib/types/user";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { cn } from "@/lib/utils";

const NOT_A_REAL_DEVICE_NAME = new Set(["unknown", "auth_token", "web"]);

function browserOnOs(ua: string) {
  let os = "Unknown OS";
  if (ua.includes("Windows NT 10.0")) os = "Windows 10/11";
  else if (ua.includes("Windows NT")) os = "Windows";
  else if (ua.includes("Mac OS X")) os = "macOS";
  else if (ua.includes("Android")) os = "Android";
  else if (ua.includes("iPhone")) os = "iOS";
  else if (ua.includes("Linux")) os = "Linux";
  let browser = "Unknown Browser";
  if (ua.includes("Edg")) browser = "Edge";
  else if (ua.includes("Chrome")) browser = "Chrome";
  else if (ua.includes("Firefox")) browser = "Firefox";
  else if (ua.includes("Safari")) browser = "Safari";
  return `${browser} on ${os}`;
}

export function deviceName(session: Session) {
  if (session.device_label) return session.device_label;
  if (session.name && !NOT_A_REAL_DEVICE_NAME.has(session.name.toLowerCase())) return session.name;
  const ua = session.user_agent || "";
  if (!ua) return session.name?.toLowerCase() === "web" ? "Web Browser" : "Unnamed device";
  return browserOnOs(ua);
}

function isPhone(session: Session) {
  const ua = (session.user_agent || "").toLowerCase();
  return ua.includes("android") || ua.includes("iphone");
}

interface DeviceRowProps {
  session: Session;
  deviceId: string | null | undefined;
  branchName: string | null | undefined;
  canRename: boolean;
  onRename: () => void;
  onSignOut: () => void;
}

export function DeviceRow({ session, deviceId, branchName, canRename, onRename, onSignOut }: DeviceRowProps) {
  const name = deviceName(session);
  const Icon = isPhone(session) ? Smartphone : Monitor;
  const seen = session.is_current
    ? "Active now"
    : `Last active ${formatDateSafe(session.last_used_at || session.created_at, "dd/MM/yyyy HH:mm", "unknown")}`;

  return (
    <div className="flex items-start gap-4 px-5 py-4 sm:px-6">
      <div
        className={cn(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
          session.is_current ? "bg-primary/10 text-primary" : "bg-slate-100 text-slate-500 dark:bg-slate-800",
        )}
      >
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{name}</span>
          {session.is_current && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">This device</span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {branchName ? (
            <>
              Works as <span className="font-semibold text-foreground">{branchName}</span> ·{" "}
            </>
          ) : null}
          {seen}
        </p>
        <p className="font-mono text-xs text-muted-foreground select-all">
          {[deviceId, session.ip_address || "Unknown IP"].filter(Boolean).join(" · ")}
        </p>
      </div>
      {!session.is_current && (
        <RowActions
          name={name}
          menu={[
            ...(canRename ? [{ label: "Rename", onSelect: onRename }] : []),
            { label: "Sign out", onSelect: onSignOut, destructive: true },
          ]}
        />
      )}
    </div>
  );
}
