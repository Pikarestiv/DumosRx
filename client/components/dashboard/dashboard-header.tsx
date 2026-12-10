"use client";

import { useCallback } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/context/auth-context";
import { hasPermission, useHasPermission } from "@/lib/hooks/use-permissions";
import { useStore } from "@/lib/context/store-context";
import { useInventoryAudit } from "@/lib/context/inventory-audit-context";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { formatHeaderDate } from "@/lib/utils/date-utils";
import { getPageInfo, resolveHeaderAction, resolveSecondaryHeaderAction } from "@/lib/constants/dashboard-page-routes";
import { SyncIndicator } from "./sync-indicator";
import { NotificationBell } from "./notification-bell";
import { AssistantLauncher } from "@/components/assistant/assistant-launcher";
import { UserNav } from "./user-nav";
import { UserProfileBadge } from "./user-profile-badge";
import { LiveClock } from "./live-clock";
import { HeaderStoreSwitcher } from "./header-store-switcher";
import { HeaderPageHeading } from "./header-page-heading";
import { HeaderActionButton } from "./header-action-button";
import { Button } from "@/components/ui/button";
import { useMediaQuery } from "@/hooks/use-media-query";

// Start Audit's `path` is a signal route (see dashboard-page-routes.ts), not a real page - it exists purely so useStockBat…
// Rationale: docs/CLIENT_COMMENTS.md#block-components-dashboard-dashboard-header-tsx-L24
const START_AUDIT_PATH = "/inventory/audits";

interface DashboardHeaderProps {
  onOpenFeedback?: () => void;
}

export function DashboardHeader({ onOpenFeedback }: DashboardHeaderProps) {
  const pathname = usePathname() || "/";
  const { user, canManageStockBatch, isAdmin, permissionGroup } = useAuth();
  const { storeProfile, availableStores, activeStoreId, switchStore } = useStore();
  const { setIsAuditing } = useInventoryAudit();
  const { canManageMultiStore } = useFeatureGate();
  const canPerformStockAudit = useHasPermission("perform_stock_audit");
  // Delegates to the same pure hasPermission() useHasPermission wraps, so a route's actionPermission is enforced whatever ke…
  // Rationale: docs/CLIENT_COMMENTS.md#block-components-dashboard-dashboard-header-tsx-L45
  const hasActionPermission = useCallback(
    (key: string) => hasPermission(user, permissionGroup, key),
    [user, permissionGroup],
  );
  // Plan entitlement AND this device actually having synced 2+ stores — same combination stock-movements.tsx's canTransferSt…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-dashboard-dashboard-header-tsx-L53
  const hasMultiStoreAccess = canManageMultiStore && availableStores.length > 1;

  const pageInfo = getPageInfo(pathname);
  const action = resolveHeaderAction(
    pathname,
    pageInfo,
    canManageStockBatch,
    isAdmin,
    hasMultiStoreAccess,
    user?.role === "sales_staff",
    hasActionPermission,
  );
  const secondaryAction = resolveSecondaryHeaderAction(
    pathname,
    pageInfo,
    canPerformStockAudit,
  );
  const isSettingsRoute = pathname.startsWith("/settings");
  const isDesktopWidth = useMediaQuery("(min-width: 640px)");

  return (
    <header className="h-auto min-h-16 py-4 bg-card sm:bg-background border-b border-border sm:border-b-0 flex flex-col justify-center px-4 sm:px-6 shrink-0">
      <div className="flex items-center justify-between w-full">
        {/* Left side (Desktop & Mobile) */}
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <HeaderStoreSwitcher
              storeProfile={storeProfile}
              availableStores={availableStores}
              activeStoreId={activeStoreId}
              onSwitchStore={switchStore}
              isAdmin={isAdmin}
            />
            <span className="hidden sm:inline-block text-border">•</span>
            <span className="hidden sm:inline-block">{formatHeaderDate()}</span>
            <LiveClock />
          </div>

          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
            <HeaderPageHeading pageInfo={pageInfo} firstName={user?.first_name} />
          </div>
        </div>

        {/* Right side */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          {/* Desktop only features */}
          <div className="hidden sm:flex items-center gap-3">
            {isSettingsRoute ? (
              <UserProfileBadge />
            ) : (
              <>
                {secondaryAction && (
                  secondaryAction.path === START_AUDIT_PATH ? (
                    <Button variant="outline" onClick={() => setIsAuditing(true)}>
                      {secondaryAction.label}
                    </Button>
                  ) : (
                    <HeaderActionButton action={secondaryAction} variant="outline" />
                  )
                )}
                {action && <HeaderActionButton action={action} />}
              </>
            )}
          </div>

          {/* Assistant */}
          <div className="relative border border-border/50 rounded-full sm:p-0.5">
            <AssistantLauncher />
          </div>

          {/* Notification Bell */}
          <div className="relative border border-border/50 rounded-full sm:p-0.5">
            <NotificationBell />
          </div>

          {/* Mobile User Nav */}
          <div className="sm:hidden">
            <UserNav onOpenFeedback={onOpenFeedback} />
          </div>
        </div>
      </div>

      {/* Mobile Bottom Row. Genuinely not rendered above `sm` rather than CSS-hidden: — docs/CLIENT_COMMENTS.md#block-components-dashboard-dashboard-header-tsx-L138 */}
      {!isDesktopWidth && (
      <div className="mt-3 flex items-center justify-between w-full gap-2">
        {isSettingsRoute ? (
          <>
            <div className="flex-1 overflow-x-auto overflow-y-hidden touch-hide-scrollbar">
              <UserProfileBadge />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <SyncIndicator collapsed={true} isMobileHeader={true} />
            </div>
          </>
        ) : (
          <>
            <SyncIndicator collapsed={false} isMobileHeader={true} />

            {action && (
              <div className="flex items-center gap-2 shrink-0">
                <HeaderActionButton action={action} size="compact" />
              </div>
            )}
          </>
        )}
      </div>
      )}
    </header>
  );
}
