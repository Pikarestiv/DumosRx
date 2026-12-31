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
import { LiveClock } from "./live-clock";
import { HeaderStoreSwitcher } from "./header-store-switcher";
import { HeaderPageHeading } from "./header-page-heading";
import { HeaderActionButton } from "./header-action-button";
import { Button } from "@/components/ui/button";
import { useMediaQuery } from "@/hooks/use-media-query";

// Start Audit's `path` is a signal route (see dashboard-page-routes.ts), not a real page - it exists purely so useStockBat…
// Rationale: docs/CLIENT_COMMENTS.md#block-components-dashboard-dashboard-header-tsx-L24
const START_AUDIT_PATH = "/inventory/audits";
const NEW_SALE_PATH = "/pos";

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
  const isDesktopWidth = useMediaQuery("(min-width: 640px)");
  const phoneAction = action?.path === NEW_SALE_PATH ? null : action;
  const heading = <HeaderPageHeading pageInfo={pageInfo} firstName={user?.first_name} />;

  return (
    <header className="h-auto min-h-16 py-4 bg-card sm:bg-background border-b border-border sm:border-b-0 flex flex-col justify-center px-4 sm:px-6 shrink-0">
      <div className="flex items-center justify-between w-full gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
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

          {isDesktopWidth && (
            <div data-header-heading-row className="flex min-w-0 flex-wrap items-center gap-1.5">
              {heading}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
          {isDesktopWidth && (
            <>
              <SyncIndicator variant="badge" />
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

          <div className="relative border border-border/50 rounded-full sm:p-0.5">
            <AssistantLauncher />
          </div>

          <div className="relative border border-border/50 rounded-full sm:p-0.5">
            <NotificationBell />
          </div>

          {!isDesktopWidth && <UserNav onOpenFeedback={onOpenFeedback} />}
        </div>
      </div>

      {!isDesktopWidth && (
        <div data-header-heading-row className="mt-2 flex w-full items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1">{heading}</div>
          <div className="flex shrink-0 items-center gap-2">
            {phoneAction && <HeaderActionButton action={phoneAction} size="compact" />}
            <SyncIndicator variant="badge" />
          </div>
        </div>
      )}
    </header>
  );
}
