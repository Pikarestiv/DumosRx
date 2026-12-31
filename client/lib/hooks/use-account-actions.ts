"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { LogOut, Lock, Repeat, HelpCircle, Sparkles, type LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/context/auth-context";
import { useAutoLockStore } from "@/lib/hooks/use-auto-lock";
import { getSyncQueueCount } from "@/lib/db/queries/setup";
import { queryKeys } from "@/lib/query-keys";
import { clearRecentUsers } from "@/lib/storage-keys";
import { useAssistantPanel } from "@/lib/store/use-assistant-panel";
import { ASSISTANT_FEATURE_KEY, ASSISTANT_NAME } from "@/components/assistant/assistant-brand";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { hasActiveStockAuditCount } from "@/lib/hooks/use-stock-audit-draft";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { AccountExitAction } from "@/components/dashboard/unsynced-logout-dialog";

export interface NavAction {
  key: string;
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  destructive?: boolean;
  shortcut?: string;
}

interface UseAccountActionsOptions {
  onClose: () => void;
  onOpenFeedback?: () => void;
}

// Shared by every surface that offers account-level actions (desktop dropdown + its own mobile avatar drawer in user-nav.tsx, and the bottom n…
// Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-account-actions-ts-L29
export function useAccountActions({
  onClose,
}: UseAccountActionsOptions) {
  const { logout } = useAuth();
  const router = useRouter();
  const { canUseAiAssistant, withRestriction } = useFeatureGate();
  const [exitAction, setExitAction] = useState<AccountExitAction | null>(null);
  const hydrated = useHydrated();
  const lockShortcut =
    hydrated && navigator.userAgent.includes("Mac") ? "⌘L" : "Ctrl+L";

  const { data: pendingCountData } = useQuery({
    ...queryKeys.sync.queueCount(),
    queryFn: () => getSyncQueueCount(),
  });
  const pendingCount = pendingCountData || 0;

  const performFullLogout = () => {
    clearRecentUsers();
    logout();
    router.push("/login");
  };

  // Not destructive: the local session/data stays intact, this just shows the same lock screen used for idle re-auth, forced to account-selectio…
  // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-account-actions-ts-L57
  const performSwitch = () => useAutoLockStore.getState().lockForSwitch();

  const handleSwitchAccount = () => {
    onClose();
    if (hasActiveStockAuditCount()) setExitAction("switch");
    else performSwitch();
  };

  const handleFullLogout = () => {
    onClose();
    if (pendingCount > 0 || hasActiveStockAuditCount()) setExitAction("logout");
    else performFullLogout();
  };

  const navActions: NavAction[] = [
    {
      key: "assistant",
      label: `Ask ${ASSISTANT_NAME} (Beta)`,
      icon: Sparkles,
      onClick: withRestriction(
        () => {
          onClose();
          useAssistantPanel.getState().open();
        },
        {
          enforceMobileAccess: false,
          featureAllowed: canUseAiAssistant,
          featureKey: ASSISTANT_FEATURE_KEY,
        },
      ),
    },
    {
      key: "help",
      label: "Help & Support",
      icon: HelpCircle,
      onClick: () => {
        onClose();
        router.push("/help");
      },
    },
    {
      key: "lock",
      label: "Lock",
      icon: Lock,
      shortcut: lockShortcut,
      onClick: () => {
        onClose();
        useAutoLockStore.getState().lock();
      },
    },
    {
      key: "switch",
      label: "Switch Account",
      icon: Repeat,
      onClick: handleSwitchAccount,
    },
    {
      key: "logout",
      label: "Log out completely",
      icon: LogOut,
      onClick: handleFullLogout,
      destructive: true,
    },
  ];

  return {
    navActions,
    exitDialog: {
      action: exitAction,
      pendingCount,
      countInProgress: exitAction !== null && hasActiveStockAuditCount(),
      onOpenChange: (open: boolean) => {
        if (!open) setExitAction(null);
      },
      onConfirm: () => {
        const action = exitAction;
        setExitAction(null);
        onClose();
        if (action === "switch") performSwitch();
        else performFullLogout();
      },
    },
  };
}
