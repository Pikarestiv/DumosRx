"use client";

import { AuthModal } from "./auth-modal";
import { useSyncIndicatorState } from "@/lib/hooks/use-sync-indicator-state";
import { useSyncSummary } from "@/lib/hooks/use-sync-summary";
import { SyncPill } from "./sync-pill";
import { SyncBadge } from "./sync-badge";
import { isExpectedPlanRestriction } from "@/lib/utils/error-logger";
import { withStaleSync } from "@/lib/utils/sync-headline";

export function SyncIndicator({
  collapsed = false,
  isMobileHeader = false,
  variant,
}: {
  collapsed?: boolean;
  isMobileHeader?: boolean;
  variant?: "badge";
}) {
  const {
    status,
    lastSync,
    isSyncInProgress,
    errorMessage,
    showAuthModal,
    setShowAuthModal,
    isImpersonating,
    handleManualSync,
  } = useSyncIndicatorState();

  const sessionEnded = !!errorMessage && /unauthenticated|re-link/i.test(errorMessage);
  const summary = useSyncSummary({
    syncingOverride: isSyncInProgress,
    failedOverride: status === "error" && !sessionEnded && !isExpectedPlanRestriction(errorMessage),
    sessionEndedOverride: sessionEnded,
  });

  return (
    <>
      {isMobileHeader || variant === "badge" ? (
        <SyncBadge summary={{ ...summary, headline: withStaleSync(summary.headline, summary.visible, lastSync) }} onSyncNow={isImpersonating ? undefined : () => void handleManualSync()} />
      ) : (
        <SyncPill
          summary={summary}
          collapsed={collapsed}
          isImpersonating={isImpersonating}
          isSyncInProgress={isSyncInProgress}
          lastSync={lastSync}
          onSyncNow={() => void handleManualSync()}
        />
      )}
      <AuthModal open={showAuthModal} onOpenChange={setShowAuthModal} />
    </>
  );
}
