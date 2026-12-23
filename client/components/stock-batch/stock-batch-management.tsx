"use client";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { StockBatchTabNav } from "./stock-batch-tab-nav";
import { StockOverview } from "./stock-overview";
import { StockMovements } from "./stock-movements";
import { StockAdjustmentsLedger } from "./stock-adjustments-ledger";
import { ProductDatabase } from "@/components/products/product-database";
import { ServicesDatabase } from "@/components/services/services-database";
import { Button } from "@/components/ui/button";
import { StockBatchMetrics } from "./stock-batch-metrics";
import { formatMetricCurrency } from "@/lib/utils";
import { useStockBatchManagement } from "@/lib/hooks/use-stock-batch-management";
import { useStore } from "@/lib/context/store-context";
import { DeviceToolsButton } from "@/components/devices/device-tools-button";

export function StockBatchManagement({
  currentTab = "overview",
}: {
  currentTab?: string;
}) {
  const {
    canPerformStockAudit,
    canViewAdjustmentHistory,
    setIsAuditing,
    stats,
    handleTabChange,
  } = useStockBatchManagement(currentTab);
  const { storeProfile } = useStore();

  return (
    <div className="flex flex-col gap-6 relative lg:flex-1 lg:min-h-0">
      <Tabs
        value={currentTab}
        onValueChange={handleTabChange}
        className="flex flex-col lg:flex-1 lg:min-h-0 gap-6"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <StockBatchTabNav
            canViewAdjustmentHistory={canViewAdjustmentHistory}
          />

          {/* Desktop: shown as the header's secondary action (see dashboard-page-routes.ts's inventory routes). — docs/CLIENT_COMMENTS.md#block-components-stock-batch-stock-batch-management-tsx-L38 */}
          <DeviceToolsButton />
          {canPerformStockAudit && (
            <Button className="md:hidden" onClick={() => setIsAuditing(true)}>
              Start Audit
            </Button>
          )}
        </div>

        <TabsContent
          value="catalog"
          className="flex flex-col flex-1 min-h-0 mt-0"
        >
          <ProductDatabase />
        </TabsContent>

        <TabsContent
          value="services"
          className="flex flex-col flex-1 min-h-0 mt-0"
        >
          <ServicesDatabase />
        </TabsContent>

        <TabsContent
          value="overview"
          className="flex flex-col flex-none mt-0 gap-6 lg:flex-1 lg:min-h-0 lg:pb-4"
        >
          <StockBatchMetrics
            stock_batchValue={stats.totalStockBatchValue}
            retailValue={stats.totalRetailValue}
            totalProducts={stats.totalProducts}
            lowStockCount={stats.lowStockCount}
            expiringCount={stats.expiringSoonCount}
            activeCategories={stats.activeCategories}
            formatCurrency={(amount) =>
              formatMetricCurrency(amount, storeProfile?.currency)
            }
          />
          <StockOverview />
        </TabsContent>

        {canViewAdjustmentHistory && (
          <TabsContent
            value="ledger"
            className="flex flex-col flex-1 min-h-0 mt-0"
          >
            <StockMovements />
          </TabsContent>
        )}

        {canViewAdjustmentHistory && (
          <TabsContent
            value="adjustments"
            className="flex flex-col flex-1 min-h-0 mt-0"
          >
            <StockAdjustmentsLedger />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
