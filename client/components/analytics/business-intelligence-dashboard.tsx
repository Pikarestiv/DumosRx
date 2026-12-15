"use client";

import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Download } from "lucide-react";
import { useBusinessIntelligenceDashboard } from "@/lib/hooks/use-business-intelligence-dashboard";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { ReportFiltersBar } from "@/components/reports/report-filters-bar";
import { BIKeyMetrics } from "./bi-key-metrics";
import { SalesAnalyticsTab } from "./sales-analytics-tab";
import { ProfitLossTab } from "./profit-loss-tab";
import { StockBatchInsightsTab } from "./stock-batch-insights-tab";
import { CustomerBehaviorTab } from "./customer-behavior-tab";
import { StaffPerformanceTab } from "./staff-performance-tab";
import { AnalyticsTabNav } from "./analytics-tab-nav";
import { ReportFreshnessNote } from "@/components/reports/report-freshness-note";
import { useReportFreshness } from "@/lib/hooks/use-report-freshness";

export function BusinessIntelligenceDashboard() {
  const canViewFinancialReports = useHasPermission("view_financial_reports");
  const {
    filters,
    setFilters,
    activeTab,
    setActiveTab,
    exporting,
    handleExportReports,
    grossSales,
    netSales,
    totalRevenue,
    totalTransactions,
    stock_batchValue,
    activeCustomers,
    monthlySalesData,
    dailySalesData,
    paymentBreakdown,
    productPerformance,
    cashierPerformance,
    salesByCategory,
    formattedCategoryData,
    totalCogs,
    totalExpenses,
    stockLoss,
    grossProfit,
    netProfit,
    uncostedRevenue,
    grossMarginKnown,
    stock_batchAlerts,
    purchasePatterns,
    liveCustomerMetrics,
  } = useBusinessIntelligenceDashboard();
  const freshness = useReportFreshness();

  return (
    <div className="space-y-5 p-1">
      <div className="flex flex-col md:flex-row md:items-center gap-2.5">
        <ReportFiltersBar value={filters} onChange={setFilters} />
        {canViewFinancialReports && (
          <button
            onClick={() => void handleExportReports()}
            disabled={exporting}
            className="flex items-center gap-1.5 border bg-background text-foreground text-[13px] font-semibold px-4 py-2.5 rounded-[10px] cursor-pointer hover:bg-primary/10 hover:text-primary transition-colors disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            {exporting ? "Exporting..." : "Export Reports"}
          </button>
        )}
      </div>

      <ReportFreshnessNote freshness={freshness} />

      <BIKeyMetrics
        totalRevenue={totalRevenue}
        totalTransactions={totalTransactions}
        stock_batchValue={stock_batchValue}
        activeCustomers={activeCustomers}
        netProfit={grossMarginKnown ? netProfit : null}
        canViewFinancialReports={canViewFinancialReports}
      />

      {/* Main Analytics Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-5">
        <AnalyticsTabNav canViewFinancialReports={canViewFinancialReports} />

        <TabsContent value="sales" className="space-y-6 mt-0">
          <SalesAnalyticsTab
            monthlySalesData={monthlySalesData}
            dailySalesData={dailySalesData}
            paymentBreakdown={paymentBreakdown}
            methodFiltered={!!filters.paymentMethod}
            productPerformance={productPerformance}
            formattedCategoryData={formattedCategoryData}
          />
        </TabsContent>

        {canViewFinancialReports && (
          <TabsContent value="profit-loss" className="space-y-6 mt-0">
            <ProfitLossTab
              grossSales={grossSales}
              netSales={netSales}
              totalCogs={totalCogs}
              totalExpenses={totalExpenses}
              stockLoss={stockLoss}
              grossProfit={grossMarginKnown ? grossProfit : null}
              netProfit={grossMarginKnown ? netProfit : null}
              uncostedRevenue={uncostedRevenue}
              monthlySalesData={monthlySalesData}
            />
          </TabsContent>
        )}

        <TabsContent value="stock_batches" className="space-y-6 mt-0">
          <StockBatchInsightsTab
            stock_batchAlerts={stock_batchAlerts}
            salesByCategory={salesByCategory}
          />
        </TabsContent>

        <TabsContent value="customers" className="space-y-6 mt-0">
          <CustomerBehaviorTab
            customerMetrics={liveCustomerMetrics}
            purchasePatterns={purchasePatterns}
          />
        </TabsContent>

        <TabsContent value="staff" className="space-y-6 mt-0">
          <StaffPerformanceTab cashierPerformance={cashierPerformance} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
