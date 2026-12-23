import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { DATA_SYNC_ROUTE } from "@/lib/constants/settings-tabs";
import type { SyncSummaryState } from "@/lib/hooks/use-sync-summary";

const ASK_OWNER = (
  <>
    Ask the owner or a manager to open <span className="font-semibold text-foreground">Settings, Data &amp; sync</span>.
  </>
);

function badgeTitle(summary: SyncSummaryState): string {
  const n = summary.headline.kind === "stuck" ? summary.cards.filter((c) => c.cause !== "session").length : 0;
  if (n > 0) return n === 1 ? "1 thing needs attention" : `${n} things need attention`;
  return summary.headline.title;
}

/** The badge panel: what's happening, counts, and where to go next. */
export function SyncBadgePanel({
  summary,
  canOpenSettings,
  onNavigate,
  onSyncNow,
}: {
  summary: SyncSummaryState;
  canOpenSettings: boolean;
  onNavigate: () => void;
  onSyncNow?: () => void;
}) {
  const stuck = summary.headline.kind === "stuck";
  const stuckCards = summary.cards.filter((c) => c.cause !== "session").length;
  const sending = Math.max(0, summary.visible - summary.stuckChanges);

  return (
    <div className="text-sm">
      <div className="space-y-1 px-5 pt-5 pb-3">
        <p className="text-base font-semibold">{badgeTitle(summary)}</p>
        <p className="text-muted-foreground">
          {stuck || summary.visible > 0 ? "Your sales are saved on this device. You can keep selling." : summary.headline.sentence}
        </p>
      </div>
      <dl className="mx-5 divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
        <div className="flex justify-between py-3">
          <dt>Sending by themselves</dt>
          <dd className="font-semibold tabular-nums">{sending}</dd>
        </div>
        <div className="flex justify-between py-3">
          <dt>Stuck</dt>
          <dd className={cn("font-semibold tabular-nums", stuckCards > 0 && "text-amber-700 dark:text-amber-300")}>{stuckCards}</dd>
        </div>
        <div className="flex justify-between py-3">
          <dt>Last synced</dt>
          <dd className="text-muted-foreground">{formatDateSafe(summary.lastSentAt, "dd/MM/yyyy HH:mm", "never")}</dd>
        </div>
      </dl>
      <div className="mt-1 space-y-2 border-t border-slate-100 bg-muted/40 px-5 py-4 dark:border-slate-800">
        {canOpenSettings ? (
          <Button asChild className="min-h-11 w-full" variant={stuck ? "default" : "outline"}>
            <Link href={DATA_SYNC_ROUTE} onClick={onNavigate}>
              {stuck ? "See what's stuck" : "Open Data & sync"}
            </Link>
          </Button>
        ) : (
          <p className="text-muted-foreground">{ASK_OWNER}</p>
        )}
        {onSyncNow && (
          <Button
            variant="outline"
            className="min-h-11 w-full"
            onClick={onSyncNow}
            disabled={!summary.online || summary.syncing}
            aria-busy={summary.syncing}
          >
            Sync now
          </Button>
        )}
      </div>
    </div>
  );
}

/** The sidebar pill's hover details: the headline, last sync and a way into Data & sync. */
export function SyncPillDetails({
  summary,
  lastSyncLabel,
  canSync,
  canOpenSettings,
}: {
  summary: SyncSummaryState;
  lastSyncLabel: string | null;
  canSync: boolean;
  canOpenSettings: boolean;
}) {
  return (
    <div className="space-y-1.5 text-xs">
      <p className="font-bold">{summary.headline.title}</p>
      <p className="leading-relaxed text-muted-foreground">{summary.headline.sentence}</p>
      {lastSyncLabel && <p className="text-muted-foreground">Last synced {lastSyncLabel}</p>}
      {canSync && <p className="font-medium text-foreground">Click the pill to sync now.</p>}
      {canOpenSettings ? (
        <Link
          href={DATA_SYNC_ROUTE}
          onClick={(e) => e.stopPropagation()}
          className="inline-flex min-h-8 items-center font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
        >
          Open Data &amp; sync
        </Link>
      ) : (
        <p className="text-muted-foreground">{ASK_OWNER}</p>
      )}
    </div>
  );
}
