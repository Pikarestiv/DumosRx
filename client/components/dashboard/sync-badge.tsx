"use client";

import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { SETTINGS_TAB_PERMISSIONS } from "@/lib/constants/settings-tabs";
import { cn } from "@/lib/utils";
import type { SyncSummaryState } from "@/lib/hooks/use-sync-summary";
import { SyncStateIcon, TONE_SURFACE } from "./sync-tone";
import { SyncBadgePanel } from "./sync-details";

/** Header badge: icon only when up to date, icon + short text otherwise; tapping opens the panel. */
export function SyncBadge({ summary, onSyncNow }: { summary: SyncSummaryState; onSyncNow?: () => void }) {
  const [open, setOpen] = useState(false);
  const isPhone = useMediaQuery("(max-width: 639px)");
  const canOpenSettings = useHasPermission(SETTINGS_TAB_PERMISSIONS["data-sync"]);
  const { headline } = summary;
  const text = isPhone ? headline.badgeShort : headline.badge;

  const trigger = (
    <button
      type="button"
      data-testid="sync-badge"
      aria-label={`Sync: ${headline.title}`}
      className={cn(
        "inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        TONE_SURFACE[headline.tone],
      )}
    >
      <SyncStateIcon kind={headline.kind} className="h-4 w-4" />
      {text && <span aria-hidden>{text}</span>}
    </button>
  );

  const panel = (
    <SyncBadgePanel
      summary={summary}
      canOpenSettings={canOpenSettings}
      onNavigate={() => setOpen(false)}
      onSyncNow={onSyncNow}
    />
  );

  if (isPhone) {
    return (
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>{trigger}</DrawerTrigger>
        <DrawerContent className="pb-[env(safe-area-inset-bottom)]">
          <DrawerTitle className="sr-only">Sync status</DrawerTitle>
          {panel}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-80 overflow-hidden rounded-2xl bg-background/95 p-0 shadow-sm backdrop-blur-sm"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        {panel}
      </PopoverContent>
    </Popover>
  );
}
