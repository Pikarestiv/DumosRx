"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getDashboardOverviewData } from "@/lib/db/queries/reports";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { queryKeys } from "@/lib/query-keys";
import { formatCurrency } from "@/lib/utils";
import { activityInstant, describeDashboardActivity, type ActivityDisplay } from "@/lib/utils/dashboard-activity-display";
import type { ActivityFeedItem } from "@/lib/types/dashboard-activity";

export const DASHBOARD_ACTIVITY_LIMIT = 10;

export interface DashboardActivityRow extends ActivityFeedItem {
  display: ActivityDisplay;
  at: Date | null;
}

export function useDashboardActivityFeed(): { rows: DashboardActivityRow[]; isLoading: boolean } {
  const { user } = useAuth();
  const { storeProfile } = useStore();
  const name = useDisplayName();
  const viewerId = useHasPermission("view_activity_log") ? undefined : user?.id;

  const { data, isLoading } = useQuery({
    ...queryKeys.dashboard.overview(viewerId),
    queryFn: () => getDashboardOverviewData(viewerId),
    enabled: !!user,
  });

  const currency = storeProfile?.currency;
  const rows = useMemo(
    () =>
      (data?.recentActivities ?? []).slice(0, DASHBOARD_ACTIVITY_LIMIT).map((activity): DashboardActivityRow => {
        const display = describeDashboardActivity(activity, { name, money: (n) => formatCurrency(n, currency) });
        const at = activityInstant(activity);
        return {
          id: activity.id,
          type: activity.activity_type,
          displayType:
            activity.activity_type === "sale" && activity.prescription_id ? "prescription_sale" : activity.activity_type,
          message: display.title,
          timestamp: at?.toISOString() ?? "",
          amount: display.amount ?? "",
          rawSale: activity.activity_type === "sale" ? activity : undefined,
          rawActivity: activity,
          display,
          at,
        };
      }),
    [data, name, currency],
  );

  return { rows, isLoading: !!user && isLoading };
}
