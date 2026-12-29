"use client";

import { AuthModal } from "./auth-modal";
import { useSyncIndicatorState } from "@/lib/hooks/use-sync-indicator-state";

export function AutoSyncDaemon() {
  const { showAuthModal, setShowAuthModal } = useSyncIndicatorState({ runDaemon: true });
  return <AuthModal open={showAuthModal} onOpenChange={setShowAuthModal} />;
}
