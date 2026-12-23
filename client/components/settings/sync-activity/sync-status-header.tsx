import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SyncStateIcon, TONE_ICON_TILE } from "@/components/dashboard/sync-tone";
import { WRAP_ROW, WRAP_ROW_TEXT } from "@/components/settings/shared/settings-card";
import { cn } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { SyncSummaryState } from "@/lib/hooks/use-sync-summary";
import { BILLING_ROUTE } from "@/lib/hooks/use-billing-link";

function when(iso: string | null, now: Date): string {
  if (!iso) return "never";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "never";
  const sameDay = at.toDateString() === now.toDateString();
  return sameDay ? `today, ${formatDateSafe(at, "HH:mm", "")}` : formatDateSafe(at, "dd/MM/yyyy HH:mm", "never");
}

export function SyncStatusHeader({
  summary,
  isCloudLinked,
  onSync,
  onLink,
  now,
}: {
  summary: SyncSummaryState;
  isCloudLinked: boolean;
  onSync: () => void;
  onLink: () => void;
  now: number;
}) {
  const { headline } = summary;
  const today = new Date(now);
  const showOfflineWarning = headline.kind === "offline" && summary.visible > 0;

  return (
    <div className="px-5 py-5 sm:px-6">
      <div className={cn(WRAP_ROW, "items-start gap-4")}>
        <div className={cn(WRAP_ROW_TEXT, "flex items-start gap-4")}>
          <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-full", TONE_ICON_TILE[headline.tone])}>
            <SyncStateIcon kind={headline.kind} className="h-5 w-5" />
          </span>
          <div className="min-w-0" role="status" aria-live="polite">
            <p className="text-lg font-semibold">{headline.title}</p>
            <p className="text-sm text-muted-foreground">{headline.sentence}</p>
          </div>
        </div>
        {headline.fix === "billing" ? (
          <Button asChild className="min-h-11">
            <Link href={BILLING_ROUTE}>Open Billing</Link>
          </Button>
        ) : isCloudLinked ? (
          <Button
            variant="outline"
            className="min-h-11"
            onClick={onSync}
            disabled={!summary.online || summary.syncing}
            aria-busy={summary.syncing}
          >
            Sync now
          </Button>
        ) : (
          <Button className="min-h-11" onClick={onLink}>Link this device</Button>
        )}
      </div>
      {headline.progress && headline.progress.total > 0 && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className="h-full rounded-full bg-blue-500 transition-[width] motion-reduce:transition-none"
            style={{ width: `${Math.round((headline.progress.sent / headline.progress.total) * 100)}%` }}
          />
        </div>
      )}
      {showOfflineWarning && (
        <p className="mt-3 rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">
          Until these are sent, don&apos;t clear your browser data or remove DumosRx from this device.
        </p>
      )}
      {isCloudLinked && (
        <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <ArrowUp aria-hidden className="h-3.5 w-3.5" />
            Last sent {when(summary.lastSentAt, today)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ArrowDown aria-hidden className="h-3.5 w-3.5" />
            Last received {when(summary.lastReceivedAt, today)}
          </span>
        </p>
      )}
    </div>
  );
}

