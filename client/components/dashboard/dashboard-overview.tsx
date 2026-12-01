"use client";

import { describeStockValue } from "@/lib/utils/stock-value-display";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

import { Skeleton } from "@/components/ui/skeleton";
import {
  Package,
  ShoppingCart,
  TrendingUp,
  TrendingDown,
  ClipboardCheck,
} from "lucide-react";
import {
  useDashboardOverview,
  type SalesComparison,
} from "@/lib/hooks/use-dashboard-overview";
import { useMyTodaySales } from "@/lib/hooks/use-my-today-sales";
import { DashboardStats } from "./dashboard-stats";
import { DashboardRecentActivity } from "./dashboard-recent-activity";
import { DashboardQuickActions } from "./dashboard-quick-actions";
import { DashboardActionCenter } from "./dashboard-action-center";
import { DidYouKnowCard } from "./did-you-know-card";
import { TransactionDetailsDialog } from "@/components/pos/transaction-details-dialog";
import { ExpenseDetailsDialog } from "./modals/expense-details-dialog";
import { ProcurementDetailsDialog } from "./modals/procurement-details-dialog";
import { DashboardPrescriptionDetailsDialog } from "./modals/dashboard-prescription-details-dialog";
import { StockMovementDetailsDialog } from "./modals/stock-movement-details-dialog";
import { formatMetricCurrency } from "@/lib/utils";
import type { SaleWithDetails } from "@/lib/types/sale";
import type { Expense } from "@/lib/db/queries/finance";
import type { PurchaseOrder } from "@/lib/db/procurement";
import type { PrescriptionRow } from "@/lib/types/prescription";
import type { StockMovementHistoryRow } from "@/lib/types/stock-movement";
import type { ActivityFeedItem } from "@/lib/types/dashboard-activity";

function renderSalesComparison(comparison: SalesComparison) {
  if (comparison.state === "none") {
    return (
      <span className="text-muted-foreground font-medium">
        No sales yesterday
      </span>
    );
  }
  const isUp = comparison.state === "up";
  return (
    <div
      className={`flex items-center gap-1 flex-wrap ${isUp ? "text-emerald-600" : "text-red-600"}`}
    >
      {isUp ? (
        <TrendingUp className="w-3.5 h-3.5" />
      ) : (
        <TrendingDown className="w-3.5 h-3.5" />
      )}
      <span>{comparison.percent.toFixed(1)}%</span>
      <span className="text-muted-foreground font-medium">vs yesterday</span>
    </div>
  );
}

const POS_RECENT_SALES_ROUTE = "/pos?tab=history";

export function DashboardOverview() {
  const {
    t,
    storeProfile,
    selectedActivity,
    setSelectedActivity,
    stock_batchStats,
    stats,
    activeCategories,
    salesToday,
    salesComparison,
    activities,
    getActivityColor,
    isLoading,
  } = useDashboardOverview();

  const router = useRouter();
  const { isCashier, totalToday, transactionsToday } = useMyTodaySales();

  // "Product added" activity rows carry the product's own id (see
  // use-dashboard-overview.ts) and have no dedicated details dialog wired
  // up below — the real, current record for "a product was added" lives in
  // Inventory > Catalog, so route there and let product-database.tsx's
  // existing `?productId=` handling (mirrors its `?action=add` pattern)
  // open that product's detail panel directly.
  const handleActivityClick = (activity: ActivityFeedItem) => {
    if (activity.type === "product") {
      router.push(`/inventory/catalog?productId=${activity.id}`);
      return;
    }
    setSelectedActivity(activity);
  };

  const inventoryValue = describeStockValue(
    stock_batchStats.totalStockBatchValue,
    stock_batchStats.totalRetailValue,
    (amount) => formatMetricCurrency(amount, storeProfile?.currency),
  );

  const statsCards = [
    isCashier
      ? {
          title: "My Transactions Today",
          value: String(transactionsToday),
          comparison: "Sales you've rung up today",
          icon: ShoppingCart,
          colorScheme: "green" as const,
          href: POS_RECENT_SALES_ROUTE,
        }
      : {
          title: "Today's Sales",
          value: formatMetricCurrency(
            stats.dailySalesRevenue,
            storeProfile?.currency,
          ),
          comparison: renderSalesComparison(salesComparison),
          icon: ShoppingCart,
          colorScheme: "green" as const,
          href: POS_RECENT_SALES_ROUTE,
        },
    {
      title: `Active ${t("products")}`,
      value: stats.totalProducts.toLocaleString(),
      comparison: `Across ${activeCategories} categories`,
      icon: Package,
      colorScheme: "blue" as const,
      href: "/inventory/catalog",
    },
    isCashier
      ? {
          title: "My Sales Today",
          value: formatMetricCurrency(totalToday, storeProfile?.currency),
          comparison: "Your net sales so far today",
          icon: TrendingUp,
          colorScheme: "amber" as const,
          href: POS_RECENT_SALES_ROUTE,
        }
      : {
          title: "Inventory Value",
          value: formatMetricCurrency(
            inventoryValue.value,
            storeProfile?.currency,
          ),
          comparison: inventoryValue.caption ?? "Calculated stock value",
          icon: TrendingUp,
          colorScheme: "amber" as const,
          href: "/inventory/overview",
        },
    {
      title: "Orders Today",
      value: String(salesToday[0]?.count || 0),
      comparison: "Completed transactions",
      icon: ClipboardCheck,
      colorScheme: "default" as const,
      href: POS_RECENT_SALES_ROUTE,
    },
  ];

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {[...Array(4)].map((_, i) => (
            <Card key={i} className="border-border">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-4" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-20 mb-2" />
                <Skeleton className="h-3 w-32" />
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* The visual design has no page title here, but the page still needs a
          top-level heading for screen-reader/landmark navigation. */}
      <h1 className="sr-only">
        Dashboard{storeProfile?.name ? ` - ${storeProfile.name}` : ""}
      </h1>
      <DashboardStats statsCards={statsCards} />

      <DashboardActionCenter
        expiringCount={stats.expiringSoonCount}
        lowStockCount={stats.lowStockCount}
        missingExpiryCount={stats.missingExpiryCount}
        oversoldCount={stats.oversoldCount}
        oversoldProduct={stats.oversoldProduct}
        owedCount={stats.owedCount}
        owedProduct={stats.owedProduct}
      />

      <DidYouKnowCard />

      <div className="flex flex-col lg:grid lg:grid-cols-[1.4fr_1fr] gap-y-6 gap-x-5 pb-1 mb-4">
        <div className="order-2 lg:order-1 h-full">
          <DashboardRecentActivity
            activities={activities}
            getActivityColor={getActivityColor}
            onActivityClick={handleActivityClick}
          />
        </div>

        <div className="order-1 lg:order-2 h-full">
          <DashboardQuickActions />
        </div>
      </div>

      <TransactionDetailsDialog
        sale={
          selectedActivity?.type === "sale"
            ? (selectedActivity.rawActivity as unknown as SaleWithDetails)
            : null
        }
        open={selectedActivity?.type === "sale"}
        onOpenChange={(open) => !open && setSelectedActivity(null)}
        currencyCode={storeProfile?.currency}
      />
      <ExpenseDetailsDialog
        expense={
          selectedActivity?.type === "expense"
            ? (selectedActivity.rawActivity as unknown as Expense)
            : null
        }
        open={selectedActivity?.type === "expense"}
        onOpenChange={(open) => !open && setSelectedActivity(null)}
        currencyCode={storeProfile?.currency}
      />
      <ProcurementDetailsDialog
        po={
          selectedActivity?.type === "purchase_order"
            ? (selectedActivity.rawActivity as unknown as PurchaseOrder)
            : null
        }
        open={selectedActivity?.type === "purchase_order"}
        onOpenChange={(open) => !open && setSelectedActivity(null)}
        currencyCode={storeProfile?.currency}
      />
      <DashboardPrescriptionDetailsDialog
        prescription={
          selectedActivity?.type === "prescription"
            ? (selectedActivity.rawActivity as unknown as PrescriptionRow)
            : null
        }
        open={selectedActivity?.type === "prescription"}
        onOpenChange={(open) => !open && setSelectedActivity(null)}
        currencyCode={storeProfile?.currency}
      />
      <StockMovementDetailsDialog
        movement={
          selectedActivity?.type === "stock_movement"
            ? (selectedActivity.rawActivity as unknown as StockMovementHistoryRow)
            : null
        }
        open={selectedActivity?.type === "stock_movement"}
        onOpenChange={(open) => !open && setSelectedActivity(null)}
        currencyCode={storeProfile?.currency}
      />
    </div>
  );
}
