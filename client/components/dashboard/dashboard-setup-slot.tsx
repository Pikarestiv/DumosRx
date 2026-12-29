"use client";

import { useQuery } from "@tanstack/react-query";
import { getOversoldAlerts } from "@/lib/db/queries/inventory";
import { useOutstandingBackorders } from "@/lib/hooks/use-outstanding-backorders";
import { useStockBatchStats } from "@/lib/hooks/use-stock-batch-stats";
import { queryKeys } from "@/lib/query-keys";
import { DashboardActionCenter } from "./dashboard-action-center";
import { DashboardSetupCard } from "./dashboard-setup-card";

export function DashboardSetupSlot() {
  const { missingExpiryCount } = useStockBatchStats();
  const { data: oversold } = useQuery({
    ...queryKeys.stockBatches.oversoldAlerts(),
    queryFn: () => getOversoldAlerts(),
  });
  const owed = useOutstandingBackorders();

  return (
    <>
      <DashboardSetupCard />
      <DashboardActionCenter
        expiringCount={0}
        lowStockCount={0}
        missingExpiryCount={missingExpiryCount}
        oversoldCount={oversold?.length ?? 0}
        oversoldProduct={oversold?.[0]?.product}
        owedCount={owed.length}
        owedProduct={owed[0]?.productName}
      />
    </>
  );
}
