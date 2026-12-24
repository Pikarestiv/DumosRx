"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Info } from "lucide-react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { compactSyncAge, formatDateSafe, formatDistanceSafe } from "@/lib/utils/date-utils";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { SETTINGS_TAB_PERMISSIONS } from "@/lib/constants/settings-tabs";
import type { SyncSummaryState } from "@/lib/hooks/use-sync-summary";
import type { HeadlineTone } from "@/lib/utils/sync-headline";
import { SyncStateIcon } from "./sync-tone";
import { SyncPillDetails } from "./sync-details";
import { LONG_PRESSABLE_CLASS, useLongPress } from "@/hooks/use-long-press";

const HOVER_OPEN_MS = 1000;
const HOVER_CLOSE_MS = 150;

const PILL_TONE: Record<HeadlineTone, { surface: string; icon: string }> = {
  amber: { surface: "border-amber-500/50 bg-amber-500/10", icon: "text-amber-500" },
  grey: { surface: "border-muted-foreground/30 bg-sidebar-accent/5", icon: "text-muted-foreground" },
  blue: { surface: "border-blue-500/50 bg-blue-500/10", icon: "text-blue-500" },
  emerald: { surface: "border-emerald-500/50 bg-sidebar-accent/5", icon: "text-emerald-500" },
};

export function SyncPill({
  summary,
  collapsed,
  isImpersonating,
  isSyncInProgress,
  lastSync,
  onSyncNow,
}: {
  summary: SyncSummaryState;
  collapsed: boolean;
  isImpersonating: boolean;
  isSyncInProgress: boolean;
  lastSync: string | null;
  onSyncNow: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const infoButton = useRef<HTMLButtonElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canOpenSettings = useHasPermission(SETTINGS_TAB_PERMISSIONS["data-sync"]);
  const { headline } = summary;
  const tone = PILL_TONE[headline.tone];
  const label = headline.badge ?? headline.title;
  const busy = isImpersonating || isSyncInProgress;

  const schedule = (next: boolean, delay: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(next), delay);
  };
  const hover = (e: PointerEvent, next: boolean, delay: number) => {
    if (e.pointerType !== "touch" && !pinned) schedule(next, delay);
  };
  const setPinnedOpen = (next: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    setPinned(next);
    setOpen(next);
  };
  const longPress = useLongPress(() => setPinnedOpen(true));
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <div className="px-2 pb-1">
      <Popover open={open} onOpenChange={(next) => (next ? setOpen(true) : setPinnedOpen(false))}>
        <div
          className="relative"
          onPointerEnter={(e) => hover(e, true, HOVER_OPEN_MS)}
          onPointerLeave={(e) => hover(e, false, HOVER_CLOSE_MS)}
        >
          <PopoverAnchor asChild>
            <button
              id="tour-sync-indicator"
              type="button"
              data-testid="sync-now-button"
              aria-label={collapsed ? `${label}. Sync now` : undefined}
              aria-busy={isSyncInProgress}
              aria-disabled={busy || undefined}
              onClick={onSyncNow}
              onFocus={() => !pinned && schedule(true, HOVER_OPEN_MS)}
              onBlur={() => !pinned && schedule(false, HOVER_CLOSE_MS)}
              {...longPress}
              className={cn(
                LONG_PRESSABLE_CLASS,
                "group relative w-full text-left border rounded-xl transition-all duration-300 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isImpersonating ? "cursor-not-allowed opacity-70" : isSyncInProgress ? "cursor-progress" : "cursor-pointer",
                collapsed ? "p-2 border-transparent hover:bg-sidebar-accent" : cn("p-2.5", tone.surface),
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "pointer-events-none absolute inset-0 rounded-[inherit] transition-colors",
                  !collapsed && !busy && "group-hover:bg-sidebar-foreground/5",
                )}
              />
              <span className={cn("relative flex flex-col transition-all duration-300", collapsed ? "gap-0" : "gap-1.5")}>
                <span className={cn("flex items-center transition-all duration-300", collapsed ? "justify-center" : "pr-7")}>
                  <SyncStateIcon
                    kind={isSyncInProgress ? "syncing" : headline.kind}
                    className={cn("transition-all duration-300", tone.icon, collapsed ? "h-[18px] w-[18px]" : "h-3 w-3")}
                  />
                  <span
                    className={cn(
                      "text-[11px] font-bold text-sidebar-foreground uppercase tracking-tight whitespace-nowrap overflow-hidden transition-all duration-300",
                      collapsed ? "max-w-0 opacity-0 ml-0" : "max-w-[120px] opacity-100 ml-2",
                    )}
                  >
                    {label}
                  </span>
                </span>
                <span
                  className={cn(
                    "block overflow-hidden transition-all duration-300 pl-5",
                    collapsed ? "max-h-0 opacity-0" : "max-h-5 opacity-100",
                  )}
                >
                  <span
                    className="block text-[10px] text-sidebar-foreground/70 font-medium truncate"
                    title={lastSync ? formatDateSafe(lastSync, "dd/MM/yyyy HH:mm", "") : undefined}
                  >
                    Last synced {lastSync ? `${compactSyncAge(formatDistanceSafe(lastSync))} ago` : "never"}
                  </span>
                </span>
              </span>
            </button>
          </PopoverAnchor>
          <button
            type="button"
            ref={infoButton}
            aria-label="Sync details"
            aria-haspopup="dialog"
            aria-expanded={open}
            tabIndex={collapsed ? -1 : 0}
            onClick={() => setPinnedOpen(!(open && pinned))}
            className={cn(
              "absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-md text-sidebar-foreground/60 transition-[color,opacity] hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              collapsed && "pointer-events-none opacity-0",
            )}
          >
            <Info aria-hidden className="h-3.5 w-3.5" />
          </button>
          <PopoverContent
            side="right"
            align="end"
            className="w-60 bg-background/95 backdrop-blur-sm border shadow-sm"
            collisionPadding={8}
            onPointerEnter={(e) => hover(e, true, 0)}
            onPointerLeave={(e) => hover(e, false, HOVER_CLOSE_MS)}
            onInteractOutside={(e) => {
              if (infoButton.current?.contains(e.target as Node)) e.preventDefault();
            }}
            onOpenAutoFocus={(e) => {
              if (!document.activeElement?.matches('[aria-label="Sync details"]')) e.preventDefault();
            }}
          >
            <SyncPillDetails
              summary={summary}
              lastSyncLabel={lastSync ? `${formatDistanceSafe(lastSync)} ago` : null}
              canSync={!busy}
              canOpenSettings={canOpenSettings}
            />
          </PopoverContent>
        </div>
      </Popover>
    </div>
  );
}
