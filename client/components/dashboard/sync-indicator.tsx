"use client";

import { Info } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";
import { AuthModal } from "./auth-modal";
import { cn } from "@/lib/utils";
import { compactSyncAge, formatDateSafe, formatDistanceSafe } from "@/lib/utils/date-utils";
import { useSyncIndicatorState } from "@/lib/hooks/use-sync-indicator-state";
import { getSyncStatusConfig } from "./sync-indicator-status-config";

export function SyncIndicator({ collapsed = false, isMobileHeader = false }: { collapsed?: boolean; isMobileHeader?: boolean }) {
  const {
    status,
    lastSync,
    isSyncInProgress,
    errorMessage,
    showAuthModal,
    setShowAuthModal,
    isLinked,
    isImpersonating,
    pendingCount,
    isSyncOverdue,
    handleManualSync,
  } = useSyncIndicatorState();

  // Backlog alone drives visibility; isSyncOverdue only escalates urgency.
  const needsSync = pendingCount > 0;

  const currentConfig = getSyncStatusConfig({
    collapsed,
    isImpersonating,
    isSyncInProgress,
    status,
    needsSync,
    isLinked,
    isSyncOverdue,
    errorMessage,
    pendingCount,
    lastSync,
  });
  const statusLabel = currentConfig.label;
  const statusIcon = currentConfig.icon;
  const statusBorder = collapsed ? "border-transparent" : currentConfig.border;
  const desktopBg = collapsed ? "hover:bg-sidebar-accent" : currentConfig.desktopBg;
  const mobileBg = currentConfig.mobileBg;
  const tooltipText = currentConfig.tooltip;

  if (isMobileHeader) {
    return (
      <>
        <div
          role="button"
          tabIndex={0}
          title={isImpersonating ? tooltipText : undefined}
          className={cn(
            "flex items-center gap-1.5 px-3 py-1.5 rounded-full border max-w-fit transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:w-3.5 [&_svg]:h-3.5",
            mobileBg, statusBorder,
            isImpersonating ? "cursor-not-allowed opacity-60" : "cursor-pointer",
          )}
          onClick={() => void handleManualSync()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              void handleManualSync();
            }
          }}
        >
          {statusIcon}
          <span className="text-[12px] font-medium text-muted-foreground whitespace-nowrap">
            {statusLabel}
          </span>
        </div>
        <AuthModal open={showAuthModal} onOpenChange={setShowAuthModal} />
      </>
    );
  }

  return (
    <div className="px-2 pb-1">
      <TooltipProvider delayDuration={1000}>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              id="tour-sync-indicator"
              type="button"
              data-testid="sync-now-button"
              aria-label={collapsed ? `${statusLabel}. Sync now` : undefined}
              aria-busy={isSyncInProgress}
              aria-disabled={isImpersonating || isSyncInProgress || undefined}
              onClick={() => void handleManualSync()}
              className={cn(
                "group relative w-full text-left border rounded-xl transition-all duration-300 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isImpersonating ? "cursor-not-allowed opacity-70" : isSyncInProgress ? "cursor-progress" : "cursor-pointer",
                collapsed ? "p-2" : "p-2.5",
                statusBorder,
                desktopBg,
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "pointer-events-none absolute inset-0 rounded-[inherit] transition-colors",
                  !collapsed && !isImpersonating && !isSyncInProgress && "group-hover:bg-sidebar-foreground/5",
                )}
              />
              <span
                className={cn(
                  "relative flex flex-col transition-all duration-300",
                  collapsed ? "gap-0" : "gap-1.5",
                )}
              >
                <span
                  className={cn(
                    "flex items-center transition-all duration-300",
                    collapsed ? "justify-center" : "justify-between",
                  )}
                >
                  <span className="flex items-center min-w-0">
                    {statusIcon}
                    <span
                      className={cn(
                        "text-[11px] font-bold text-sidebar-foreground uppercase tracking-tight whitespace-nowrap overflow-hidden transition-all duration-300",
                        collapsed ? "max-w-0 opacity-0 ml-0" : "max-w-[100px] opacity-100 ml-2",
                      )}
                    >
                      {statusLabel}
                    </span>
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      "overflow-hidden transition-all duration-300 shrink-0 flex",
                      collapsed ? "max-w-0 opacity-0 ml-0" : "max-w-[28px] opacity-100 ml-2",
                    )}
                  >
                    <Info className="h-3.5 w-3.5 text-sidebar-foreground/60" />
                  </span>
                </span>

                <span
                  className={cn(
                    "block overflow-hidden transition-all duration-300 pl-5",
                    collapsed ? "max-h-0 opacity-0" : "max-h-5 opacity-100",
                  )}
                >
                  <span className="block text-[10px] text-sidebar-foreground/70 font-medium truncate" title={lastSync ? formatDateSafe(lastSync, "dd/MM/yyyy HH:mm", "") : undefined}>
                    Last synced {!!(lastSync) && `${compactSyncAge(formatDistanceSafe(lastSync))} ago`}
                    {!(lastSync) && "never"}
                  </span>
                </span>
              </span>
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" className="bg-card border-accent/10 max-w-[180px]">
            <div className="space-y-1">
              <p className="text-xs font-bold">Cloud Sync Engine</p>
              <p className="text-[10px] text-muted-foreground leading-relaxed">{tooltipText}</p>
              {collapsed && lastSync && (
                <p className="text-[10px] text-muted-foreground">
                  Last sync: {formatDistanceSafe(lastSync)} ago
                </p>
              )}
              {!isImpersonating && !isSyncInProgress && (
                <p className="text-[10px] font-medium text-foreground">Click to sync now.</p>
              )}
            </div>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <AuthModal open={showAuthModal} onOpenChange={setShowAuthModal} />
    </div>
  );
}
