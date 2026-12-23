"use client";

import { Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatPendingBadge, usePendingOnlineOrdersQuery } from "@/lib/hooks/use-online-orders";
import { useOnlineOrdersModal } from "@/lib/store/use-online-orders-modal";
import { formatDateSafe } from "@/lib/utils/date-utils";

export function OnlineOrdersButton() {
  const { allowed, isOnline, pendingCount, hasMore, dataUpdatedAt } = usePendingOnlineOrdersQuery();
  const { onOpen } = useOnlineOrdersModal();
  if (!allowed) return null;

  const badge = formatPendingBadge(pendingCount, hasMore);
  const checked = dataUpdatedAt ? `, last checked ${formatDateSafe(new Date(dataUpdatedAt).toISOString(), "HH:mm", "")}` : "";
  const label = pendingCount > 0 ? `Online orders, ${badge} waiting${isOnline ? "" : checked}` : "Online orders";

  return (
    <Button
      variant="outline"
      size="icon"
      onClick={() => onOpen()}
      aria-label={label}
      title={label}
      className={cn(
        "relative h-10 w-10 shrink-0 rounded-xl border-border/50 bg-background transition-colors",
        pendingCount > 0
          ? "text-emerald-700 border-emerald-500/30 hover:bg-emerald-500/10 hover:text-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-500/15 dark:hover:text-emerald-300"
          : "text-muted-foreground hover:text-accent-foreground",
      )}
    >
      <Globe className="h-5 w-5" />
      {pendingCount > 0 && (
        <span
          aria-hidden="true"
          className={cn(
            "absolute -top-1.5 -right-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] font-bold border-2 border-background",
            isOnline ? "bg-destructive text-destructive-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          {badge}
        </span>
      )}
    </Button>
  );
}

export function PendingOnlineOrdersChip({ dotOnly = false }: { dotOnly?: boolean }) {
  const { allowed, isOnline, pendingCount, hasMore } = usePendingOnlineOrdersQuery();
  if (!allowed || pendingCount === 0) return null;
  const tone = isOnline ? "bg-destructive text-destructive-foreground" : "bg-muted text-muted-foreground";
  if (dotOnly) return <span aria-hidden="true" className={cn("absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-sidebar", tone)} />;
  return (
    <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none", tone)} aria-label={`${formatPendingBadge(pendingCount, hasMore)} online orders waiting`}>
      {formatPendingBadge(pendingCount, hasMore)}
    </span>
  );
}
