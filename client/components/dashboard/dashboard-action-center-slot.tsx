"use client";

import { useQuery } from "@tanstack/react-query";
import { getOversoldAlerts } from "@/lib/db/queries/inventory";
import { useOutstandingBackorders } from "@/lib/hooks/use-outstanding-backorders";
import { queryKeys } from "@/lib/query-keys";
import { DashboardActionCenter } from "./dashboard-action-center";

export function DashboardActionCenterSlot() {
  const { data: oversold } = useQuery({
    ...queryKeys.stockBatches.oversoldAlerts(),
    queryFn: () => getOversoldAlerts(),
  });
  const owed = useOutstandingBackorders();

  return (
    <DashboardActionCenter
      oversoldCount={oversold?.length ?? 0}
      oversoldProduct={oversold?.[0]?.product}
      owedCount={owed.length}
      owedProduct={owed[0]?.productName}
    />
  );
}
