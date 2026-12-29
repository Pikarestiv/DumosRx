"use client";

import { useRouter } from "next/navigation";
import { useDashboardOverview } from "@/lib/hooks/use-dashboard-overview";
import { DashboardRecentActivity } from "./dashboard-recent-activity";
import { TransactionDetailsDialog } from "@/components/pos/transaction-details-dialog";
import { ExpenseDetailsDialog } from "./modals/expense-details-dialog";
import { ProcurementDetailsDialog } from "./modals/procurement-details-dialog";
import { DashboardPrescriptionDetailsDialog } from "./modals/dashboard-prescription-details-dialog";
import { StockMovementDetailsDialog } from "./modals/stock-movement-details-dialog";
import type { SaleWithDetails } from "@/lib/types/sale";
import type { Expense } from "@/lib/db/queries/finance";
import type { PurchaseOrder } from "@/lib/db/procurement";
import type { PrescriptionRow } from "@/lib/types/prescription";
import type { StockMovementHistoryRow } from "@/lib/types/stock-movement";
import type { ActivityFeedItem } from "@/lib/types/dashboard-activity";

export function DashboardRecentActivitySlot() {
  const { storeProfile, selectedActivity, setSelectedActivity, activities, getActivityColor } = useDashboardOverview();
  const router = useRouter();
  const currencyCode = storeProfile?.currency;
  const close = (open: boolean) => !open && setSelectedActivity(null);
  const raw = <T,>(type: ActivityFeedItem["type"]) =>
    selectedActivity?.type === type ? (selectedActivity.rawActivity as unknown as T) : null;

  const handleActivityClick = (activity: ActivityFeedItem) => {
    if (activity.type === "product") {
      router.push(`/inventory/catalog?productId=${activity.id}`);
      return;
    }
    setSelectedActivity(activity);
  };

  return (
    <>
      <DashboardRecentActivity activities={activities} getActivityColor={getActivityColor} onActivityClick={handleActivityClick} />
      <TransactionDetailsDialog sale={raw<SaleWithDetails>("sale")} open={selectedActivity?.type === "sale"} onOpenChange={close} currencyCode={currencyCode} />
      <ExpenseDetailsDialog expense={raw<Expense>("expense")} open={selectedActivity?.type === "expense"} onOpenChange={close} currencyCode={currencyCode} />
      <ProcurementDetailsDialog po={raw<PurchaseOrder>("purchase_order")} open={selectedActivity?.type === "purchase_order"} onOpenChange={close} currencyCode={currencyCode} />
      <DashboardPrescriptionDetailsDialog prescription={raw<PrescriptionRow>("prescription")} open={selectedActivity?.type === "prescription"} onOpenChange={close} currencyCode={currencyCode} />
      <StockMovementDetailsDialog movement={raw<StockMovementHistoryRow>("stock_movement")} open={selectedActivity?.type === "stock_movement"} onOpenChange={close} currencyCode={currencyCode} />
    </>
  );
}
