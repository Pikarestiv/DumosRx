"use client";

import { useRef, type ReactNode } from "react";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useBusinessIntelligenceDashboard } from "@/lib/hooks/use-business-intelligence-dashboard";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { ReportFiltersBar } from "@/components/reports/report-filters-bar";
import { SalesAnalyticsTab } from "./sales-analytics-tab";
import { ProfitLossTab } from "./profit-loss-tab";
import { StockBatchInsightsTab } from "./stock-batch-insights-tab";
import { CustomerBehaviorTab } from "./customer-behavior-tab";
import { StaffPerformanceTab } from "./staff-performance-tab";
import { AnalyticsTabNav } from "./analytics-tab-nav";
import { profitKpis, salesKpis, stockKpis } from "./tab-kpis";
import { useStore } from "@/lib/context/store-context";
import { useAnalyticsInsights } from "@/lib/hooks/use-analytics-insights";
import { formatReportMoney } from "@/lib/utils/report-cell-format";
import { ReportExportMenu } from "@/components/reports/report-export-menu";
import { TableExportMenu } from "@/components/reports/table-export-menu";
import { STAFF_EXPORT_HEADERS, staffExportRows } from "@/lib/utils/table-export";
import { ReportFreshnessNote } from "@/components/reports/report-freshness-note";
import { useReportFreshness } from "@/lib/hooks/use-report-freshness";

interface BusinessIntelligenceDashboardProps {
  branches?: ReactNode;
  initialTab?: string;
}

export function BusinessIntelligenceDashboard({ branches, initialTab }: BusinessIntelligenceDashboardProps) {
  const canViewFinancialReports = useHasPermission("view_financial_reports");
  const canViewCost = useHasPermission("view_cost_fields");
  const canExport = useHasPermission("export_reports");
  const { storeProfile } = useStore();
  const currencyCode = storeProfile?.currency;
  const money = (value: number) => formatReportMoney(value, currencyCode);
  const bi = useBusinessIntelligenceDashboard(initialTab);
  const { filters, setFilters, activeTab, setActiveTab, exporting, exportLabel, handleExportReports } = bi;
  const insights = useAnalyticsInsights(bi.dateFilter, bi.toFilter, activeTab);
  const grossProfit = bi.grossMarginKnown ? bi.grossProfit : null;
  const netProfit = bi.grossMarginKnown ? bi.netProfit : null;
  const freshness = useReportFreshness();
  const onBranches = activeTab === "branches";
  const staffRef = useRef<HTMLDivElement>(null);

  return (
    <div className="space-y-5 p-1">
      {!onBranches && <div className="flex flex-col md:flex-row md:items-center gap-2.5">
        <ReportFiltersBar value={filters} onChange={setFilters} />
        {canExport && exportLabel && <ReportExportMenu isExporting={exporting} onExport={(action) => void handleExportReports(action)} />}
        {canExport && activeTab === "staff" && insights.staffSummary.length > 0 && (
          <TableExportMenu
            title="Staff performance"
            storeName={storeProfile?.name || "Store"}
            filename="StaffPerformance"
            headers={STAFF_EXPORT_HEADERS}
            pdfRows={staffExportRows(insights.staffSummary, money)}
            csvRows={staffExportRows(insights.staffSummary, (value) => value)}
            printRef={staffRef}
          />
        )}
      </div>}

      {!onBranches && <ReportFreshnessNote freshness={freshness} />}

      {/* Main Analytics Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-5">
        <AnalyticsTabNav canViewFinancialReports={canViewFinancialReports} showBranches={!!branches} />

        <TabsContent value="sales" className="space-y-6 mt-0">
          <SalesAnalyticsTab
            kpis={salesKpis(
              { netSales: bi.totalRevenue, transactions: bi.totalTransactions, average: bi.avgTransactionValue, refunds: bi.totalRefunds, daily: bi.dailySalesData },
              money,
            )}
            busiest={insights.busiest}
            currencyCode={currencyCode}
            monthlySalesData={bi.monthlySalesData}
            dailySalesData={bi.dailySalesData}
            paymentBreakdown={bi.paymentBreakdown}
            methodFiltered={!!filters.paymentMethod}
            productPerformance={bi.productPerformance}
            formattedCategoryData={bi.formattedCategoryData}
          />
        </TabsContent>

        {canViewFinancialReports && (
          <TabsContent value="profit-loss" className="space-y-6 mt-0">
            <ProfitLossTab
              kpis={profitKpis({ netSales: bi.netSales, refunds: bi.totalRefunds, uncostedRevenue: bi.uncostedRevenue, grossProfit, expenses: bi.totalExpenses, netProfit }, money)}
              grossSales={bi.grossSales}
              netSales={bi.netSales}
              totalCogs={bi.totalCogs}
              totalExpenses={bi.totalExpenses}
              stockLoss={bi.stockLoss}
              grossProfit={grossProfit}
              netProfit={netProfit}
              uncostedRevenue={bi.uncostedRevenue}
              monthlySalesData={bi.monthlySalesData}
            />
          </TabsContent>
        )}

        <TabsContent value="stock_batches" className="space-y-6 mt-0">
          <StockBatchInsightsTab
            kpis={stockKpis(
              { costValue: bi.stock_batchValue, sellingValue: insights.stockValueAtPrice, restock: insights.restock, expiringSoon: insights.expiringSoon, canViewCost },
              money,
            )}
            restock={insights.restock}
            expiringSoon={insights.expiringSoon}
            salesByCategory={bi.salesByCategory}
            currencyCode={currencyCode}
          />
        </TabsContent>

        <TabsContent value="customers" className="space-y-6 mt-0">
          <CustomerBehaviorTab summary={insights.customerSummary} currencyCode={currencyCode} />
        </TabsContent>

        <TabsContent value="staff" className="space-y-6 mt-0">
          <div ref={staffRef}>
            <StaffPerformanceTab staff={insights.staffSummary} currencyCode={currencyCode} />
          </div>
        </TabsContent>

        {branches && (
          <TabsContent value="branches" className="mt-0">
            {branches}
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
