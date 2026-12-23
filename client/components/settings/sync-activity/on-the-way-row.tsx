import { Box, Receipt, RotateCw, Tag, User, FileText, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDateSafe, formatDistanceSafe } from "@/lib/utils/date-utils";
import { describeChange, savedWhen, type ChangeIcon } from "@/lib/utils/sync-activity-labels";
import type { SyncActivityRow } from "@/lib/db/queries/sync-activity";
import type { OnTheWayRow as OnTheWayModel } from "@/lib/hooks/use-sync-activity";

const ICONS: Record<ChangeIcon, typeof Box> = {
  sale: Receipt,
  stock: Box,
  product: Tag,
  price: Tag,
  customer: User,
  other: FileText,
};

export function ChangeTile({ icon }: { icon: ChangeIcon }) {
  const Icon = ICONS[icon];
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
      <Icon aria-hidden className="h-4 w-4" />
    </span>
  );
}

export function ChangeText({
  row,
  now,
  formatMoney,
  extra,
}: {
  row: SyncActivityRow;
  now: number;
  formatMoney: (n: number) => string;
  extra?: string | null;
}) {
  const label = describeChange(row, formatMoney);
  const at = savedWhen(row.created_at, now, (iso) => formatDateSafe(iso, "HH:mm", ""), (iso) => formatDistanceSafe(iso));
  const detail = [...label.detail, at, extra].filter(Boolean).join(" · ");
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate font-medium" title={row.created_at ? formatDateSafe(row.created_at, "dd/MM/yyyy HH:mm", "") : undefined}>
        {label.title}
      </p>
      {detail && <p className="truncate text-sm text-muted-foreground">{detail}</p>}
    </div>
  );
}

export function OnTheWayRow({
  row,
  now,
  formatMoney,
  onRetry,
}: {
  row: OnTheWayModel;
  now: number;
  formatMoney: (n: number) => string;
  onRetry: (row: OnTheWayModel) => void;
}) {
  const label = describeChange(row, formatMoney);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 sm:px-6">
      <ChangeTile icon={label.icon} />
      <ChangeText row={row} now={now} formatMoney={formatMoney} />
      {row.state === "sending" && (
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 dark:text-blue-300">
          <LoaderCircle aria-hidden className="h-4 w-4 motion-safe:animate-spin" />
          Sending
        </span>
      )}
      {row.state === "waiting" && <span className="text-sm text-muted-foreground">Waiting</span>}
      {row.state === "retrying" && (
        <span className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-muted-foreground">
            {row.retryNote} {row.nextTryInSeconds ? `Next try in ${formatSeconds(row.nextTryInSeconds)}` : "Trying again soon"}
          </span>
          <Button variant="outline" className="min-h-11" onClick={() => onRetry(row)}>
            <RotateCw aria-hidden className="mr-2 h-3.5 w-3.5" />
            Retry now
          </Button>
        </span>
      )}
    </li>
  );
}

function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)} min`;
  return `${Math.ceil(seconds / 3600)} h`;
}
