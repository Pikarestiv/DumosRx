import { TriangleAlert, Cloud, CloudOff, Clock, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HeadlineKind, HeadlineTone } from "@/lib/utils/sync-headline";

export const TONE_SURFACE: Record<HeadlineTone, string> = {
  amber: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200",
  grey: "border-border bg-background text-muted-foreground",
  blue: "border-border bg-background text-blue-700 dark:text-blue-300",
  emerald: "border-border bg-background text-emerald-700 dark:text-emerald-300",
};

export const TONE_ICON_TILE: Record<HeadlineTone, string> = {
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  grey: "bg-muted text-muted-foreground",
  blue: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  emerald: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
};

export function SyncStateIcon({ kind, className }: { kind: HeadlineKind; className?: string }) {
  const base = cn("shrink-0", className);
  if (kind === "sign_in" || kind === "stuck") return <TriangleAlert aria-hidden className={base} />;
  if (kind === "offline" || kind === "disabled") return <CloudOff aria-hidden className={base} />;
  if (kind === "syncing") return <RefreshCw aria-hidden className={cn(base, "motion-safe:animate-spin")} />;
  if (kind === "up_to_date") return <Cloud aria-hidden className={base} />;
  return <Clock aria-hidden className={base} />;
}
