import { CheckCircle2, CloudOff, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SettingsCard } from "@/components/settings/shared/settings-card";
import { cn } from "@/lib/utils";
import type { SyncActivityState } from "@/lib/hooks/use-sync-activity";
import { SyncActivityItemRow } from "./sync-activity-item-row";

const CHIPS: Array<{ key: keyof SyncActivityState["summary"]; label: string; tone: string }> = [
  { key: "pending", label: "Pending", tone: "text-amber-700 dark:text-amber-300" },
  { key: "syncing", label: "Syncing now", tone: "text-blue-700 dark:text-blue-300" },
  { key: "retrying", label: "Retrying", tone: "text-amber-700 dark:text-amber-300" },
  { key: "stuck", label: "Stuck / blocked", tone: "text-destructive" },
  { key: "syncedJustNow", label: "Synced just now", tone: "text-emerald-700 dark:text-emerald-300" },
];

export function SyncActivityView({ state }: { state: SyncActivityState }) {
  const syncButton = (
    <Button
      variant="outline"
      size="sm"
      onClick={state.syncNow}
      disabled={!state.isOnline || state.isSyncing}
      aria-busy={state.isSyncing}
    >
      <RefreshCw className={cn("mr-2 h-4 w-4", state.isSyncing && "motion-safe:animate-spin")} />
      {state.isSyncing ? "Syncing…" : "Sync now"}
    </Button>
  );

  return (
    <SettingsCard
      title="Sync activity"
      description="What this device still has to send to the cloud. Read live from this device, so it works offline."
      action={syncButton}
    >
      <ul aria-label="Sync summary" className="flex flex-wrap gap-2 px-5 py-4 sm:px-6">
        {CHIPS.map((chip) => (
          <li
            key={chip.key}
            className="flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1 text-xs dark:border-slate-800"
          >
            <span className={cn("font-semibold tabular-nums", chip.tone)}>{state.summary[chip.key]}</span>
            <span className="text-muted-foreground">{chip.label}</span>
          </li>
        ))}
      </ul>

      {!state.isOnline && (
        <p role="status" className="flex items-center gap-2 px-5 py-3 text-sm text-muted-foreground sm:px-6">
          <CloudOff className="h-4 w-4 shrink-0" />
          You are offline. Changes stay saved on this device and send when you reconnect.
        </p>
      )}

      {!state.isLoading && state.total === 0 && (
        <p className="flex items-center gap-2 px-5 py-5 text-sm text-muted-foreground sm:px-6">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          Everything is synced.
        </p>
      )}

      {state.groups.map((group) => (
        <section key={group.tableName} aria-label={group.title}>
          <h3 className="px-5 pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:px-6">
            {group.title} ({group.items.length})
          </h3>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {group.items.map((item) => (
              <SyncActivityItemRow key={item.key} item={item} onRetry={(i) => void state.retry(i)} />
            ))}
          </ul>
        </section>
      ))}

      {state.total > state.shown && (
        <p className="px-5 py-3 text-xs text-muted-foreground sm:px-6">
          Showing the {state.shown} most urgent of {state.total} changes.
        </p>
      )}
    </SettingsCard>
  );
}

