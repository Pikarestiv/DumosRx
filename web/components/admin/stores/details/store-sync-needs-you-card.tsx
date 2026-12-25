"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AlertTriangle, Check, ChevronDown, Copy, Package, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAskDevicesToReport } from "@/hooks/use-ask-devices-to-report";
import { refusalTime, storeSyncNeedsYou, type StockNeed, type StuckNeed } from "@/lib/admin/store-sync-needs-you";
import { stuckItemErrorText } from "@/lib/admin/sync-copy-error";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { cn } from "@/lib/utils";
import type { StoreSyncDevices } from "@/lib/types/admin-sync-devices";
import { DeviceIdValue } from "./store-detail-primitives";
import { CARD_SURFACE, SectionCard } from "./store-page-primitives";

const ACTION_BUTTON = "h-11 w-full rounded-xl font-semibold sm:w-auto dark:border-slate-800";

const ICON_TONE = new Map([
  ["danger", "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300"],
  ["warning", "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300"],
]);

export async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copied");
  } catch {
    toast.error("Could not copy. Select the text and copy it instead.");
  }
}

function ErrorRow({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 border-b border-slate-200 py-2.5 last:border-b-0 dark:border-slate-700">
      <dt className="text-sm text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className={cn("min-w-0 break-words text-sm text-slate-900 dark:text-slate-100", mono && "font-mono")}>{children}</dd>
    </div>
  );
}

function stuckChange(need: StuckNeed, now: Date): string {
  const item = need.item!;
  return [
    item.operation,
    item.first_refused_at ? `first refused ${refusalTime(item.first_refused_at, now)}` : null,
    item.attempts ? `tried ${item.attempts} times` : null,
  ].filter(Boolean).join(", ");
}

function StuckItem({ need, now }: { need: StuckNeed; now: Date }) {
  const [open, setOpen] = useState(false);
  const { item, device } = need;
  const change = item ? stuckChange(need, now) : "";

  return (
    <li className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-start sm:px-6">
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", ICON_TONE.get("danger"))}>
        <AlertTriangle className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-slate-900 dark:text-white">{need.title}</p>
        <p className="mt-1 max-w-3xl text-slate-600 dark:text-slate-400">{need.body}</p>
        {item && (
          <>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className="mt-2 inline-flex min-h-11 items-center gap-1 font-medium text-primary sm:min-h-0"
            >
              The error
              <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden />
            </button>
            {open && (
              <dl className="mt-2 max-w-3xl rounded-2xl bg-slate-50 px-4 py-1 dark:bg-slate-800/60">
                <ErrorRow label="Reason" mono>{item.reason}</ErrorRow>
                <ErrorRow label="Record" mono>{`${item.table_name} · ${item.record_id}`}</ErrorRow>
                {change && <ErrorRow label="Change">{change}</ErrorRow>}
                <ErrorRow label="Device" mono>
                  <DeviceIdValue deviceId={device.device_id} deviceLabel={device.device_label ?? "Unnamed device"} />
                </ErrorRow>
              </dl>
            )}
          </>
        )}
      </div>
      {item && (
        <Button variant="outline" className={ACTION_BUTTON} onClick={() => void copyToClipboard(stuckItemErrorText(device, item))}>
          <Copy className="mr-2 h-4 w-4" aria-hidden />
          Copy error
        </Button>
      )}
    </li>
  );
}

function StockItem({ need, storeId, canAct }: { need: StockNeed; storeId: string; canAct: boolean }) {
  const { ask, pending } = useAskDevicesToReport(storeId);
  return (
    <li className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-start sm:px-6">
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", ICON_TONE.get(need.tone))}>
        <Package className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-slate-900 dark:text-white">{need.title}</p>
        <p className="mt-1 max-w-3xl text-slate-600 dark:text-slate-400">{need.body}</p>
      </div>
      {canAct && (
        <Button variant="outline" className={ACTION_BUTTON} disabled={pending} onClick={() => void ask(need.deviceIds)}>
          <RefreshCw className={cn("mr-2 h-4 w-4", pending && "animate-spin")} aria-hidden />
          {need.askLabel}
        </Button>
      )}
    </li>
  );
}

export function StoreSyncNeedsYouCard({ storeId, data, now = new Date() }: { storeId: string; data?: StoreSyncDevices; now?: Date }) {
  const role = useAdminAuthStore((state) => state.user?.role);
  const state = storeSyncNeedsYou(data, now);
  if (!state) return null;

  if (state.kind === "all_good") {
    return (
      <section className={cn(CARD_SURFACE, "flex items-center gap-4 px-5 py-5 sm:px-6")}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
          <Check className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="font-semibold text-slate-900 dark:text-white">{state.title}</h2>
          <p className="mt-0.5 text-slate-600 dark:text-slate-400">{state.body}</p>
        </div>
      </section>
    );
  }

  return (
    <SectionCard title="Needs you">
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {state.items.map((need) =>
          need.kind === "stuck" ? (
            <StuckItem key={need.key} need={need} now={now} />
          ) : (
            <StockItem key={need.key} need={need} storeId={storeId} canAct={checkIsSuperAdmin(role)} />
          ),
        )}
      </ul>
    </SectionCard>
  );
}
