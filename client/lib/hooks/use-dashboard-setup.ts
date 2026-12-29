"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { normalizeStoreType } from "@/lib/constants/store-types";
import { getBusinessProfileCompleteness } from "@/lib/business-profile-completeness";
import { checkLicenseStatus } from "@/lib/licensing/licensing-manager";
import { getStaffCount } from "@/lib/db/queries/auth";
import { isTauri } from "@/lib/db/core";
import { isStandalonePwa } from "@/lib/utils/platform";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useStockBatchStats } from "@/lib/hooks/use-stock-batch-stats";
import { useWidgetPinPrompt } from "@/lib/hooks/use-widget-pin-prompt";
import { queryKeys } from "@/lib/query-keys";
import { buildSetupRows, readSetupHiddenAt, writeSetupHiddenAt, type SetupRow } from "@/lib/utils/dashboard-setup";

export interface DashboardSetup {
  rows: SetupRow[];
  hide: () => void;
  promptPinWidget: () => void;
}

export function useDashboardSetup(): DashboardSetup {
  const { user, isAuthenticated } = useAuth();
  const { storeProfile } = useStore();
  const canManageSettings = useHasPermission("manage_store_settings");
  const canManageBilling = useHasPermission("manage_billing");
  const isAdmin = useHasPermission("manage_staff");
  const { showWidgetPrompt, promptPinWidget } = useWidgetPinPrompt();
  const { missingExpiryCount } = useStockBatchStats();
  const userId = user?.id ?? "";

  const { data: license } = useQuery({
    ...queryKeys.licensing.status(),
    queryFn: () => checkLicenseStatus(),
    enabled: canManageBilling,
  });

  const { data: staffCount } = useQuery({
    ...queryKeys.staff.count(),
    queryFn: () => getStaffCount(),
    enabled: isAdmin,
  });

  const [hiddenAt, setHiddenAt] = useState<{ userId: string; at: string | null } | null>(null);
  const currentHiddenAt = hiddenAt?.userId === userId ? hiddenAt.at : readSetupHiddenAt(userId);

  const profilePercentage = storeProfile
    ? getBusinessProfileCompleteness(storeProfile, normalizeStoreType(storeProfile.store_type)).percentage
    : 100;

  const rows = buildSetupRows({
    now: new Date(),
    canManageSettings,
    canManageBilling,
    profilePercentage,
    missingExpiryCount,
    installed: isTauri() || isStandalonePwa(),
    trial: license,
    hiddenAt: currentHiddenAt,
    isAdmin,
    hasStoreProfile: !!storeProfile,
    cloudLinked: !!isAuthenticated,
    staffCount,
    widgetPrompt: showWidgetPrompt,
    tracksExpiry: storeProfile?.expiry_warning !== 0,
  });

  return {
    rows,
    promptPinWidget,
    hide: () => {
      const at = new Date().toISOString();
      if (userId) writeSetupHiddenAt(userId, at);
      setHiddenAt({ userId, at });
    },
  };
}
