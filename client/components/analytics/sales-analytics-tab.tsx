"use client";

import { useMemo } from "react";
import { Card } from "@/components/ui/card";
import { PieChart } from "lucide-react";
import type { MonthlySalesDataPoint, CategoryDistributionItem } from "@/lib/types/analytics";
import type { DailySalesPoint } from "@/lib/utils/daily-sales-series";
import { ProductPerformanceTable, type ProductPerformanceRow } from "./product-performance-table";
import { EmptyState } from "@/components/ui/empty-state";
import { SalesTrendCard } from "./sales-trend-card";
import { PaymentMethodsCard } from "./payment-methods-card";
import { InsightCard, KpiRow, isAllUncategorized, type Kpi } from "./kpi-row";
import { formatReportMoney } from "@/lib/utils/report-cell-format";
import type { PaymentMethodBreakdown } from "@/lib/db/queries/reports";

interface SalesAnalyticsTabProps {
  monthlySalesData: MonthlySalesDataPoint[];
  dailySalesData: DailySalesPoint[] | null;
  paymentBreakdown: PaymentMethodBreakdown | undefined;
  methodFiltered: boolean;
  productPerformance: ProductPerformanceRow[];
  formattedCategoryData: CategoryDistributionItem[];
  kpis: Kpi[];
  busiest: { label: string; sales: number; total: number }[];
  currencyCode?: string;
}

export function SalesAnalyticsTab({
  monthlySalesData,
  dailySalesData,
  paymentBreakdown,
  methodFiltered,
  productPerformance,
  formattedCategoryData,
  kpis,
  busiest,
  currencyCode,
}: SalesAnalyticsTabProps) {
  const busiestMax = Math.max(0, ...busiest.map((b) => b.sales));
  const showCategories = !isAllUncategorized(formattedCategoryData.map((c) => c.name));
  const categoryDistribution = useMemo(() => {
    const total = formattedCategoryData.reduce(
      (sum, c) => sum + (c.value || 0),
      0,
    );
    return formattedCategoryData.map((c) => ({
      ...c,
      percentage: total > 0 ? Math.round((c.value / total) * 100) : 0,
    }));
  }, [formattedCategoryData]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <KpiRow kpis={kpis} />
      <SalesTrendCard monthlySalesData={monthlySalesData} dailySalesData={dailySalesData} />
      <PaymentMethodsCard breakdown={paymentBreakdown} methodFiltered={methodFiltered} />
      <InsightCard title="Busiest times" sub="Number of sales in each three-hour window of the day.">
        {busiest.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted-foreground">No sales in this period.</p>
        ) : (
          <ul className="space-y-3">
            {busiest.map((window) => (
              <li key={window.label}>
                <div className="flex justify-between text-[13px] mb-1">
                  <span className="font-medium tabular-nums">{window.label}</span>
                  <span className="tabular-nums">
                    <span className="font-semibold">{window.sales} sale{window.sales === 1 ? "" : "s"}</span>{" "}
                    <span className="text-muted-foreground">{formatReportMoney(window.total, currencyCode)}</span>
                  </span>
                </div>
                <div className="h-2 bg-muted rounded-full overflow-hidden">
                  <div className="h-full bg-primary rounded-full" style={{ width: `${busiestMax ? (window.sales / busiestMax) * 100 : 0}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </InsightCard>

      <ProductPerformanceTable products={productPerformance} />

      {showCategories && (
      <Card className="p-5 border shadow-sm rounded-2xl lg:col-span-2">
        <div>
          <div className="text-[14.5px] font-semibold mb-0.5">
            Sales by Category
          </div>
          <div className="text-[12px] text-muted-foreground">
            Revenue distribution across product categories
          </div>
        </div>

        {categoryDistribution.length === 0 ? (
          <EmptyState icon={PieChart} title="No sales data" description="No sales data available for the selected filters." />
        ) : (
          <div className="flex flex-col gap-3.5">
            {categoryDistribution.map((category, index) => (
              <div key={index}>
                <div className="flex items-center justify-between mb-1.5">
                  <div className="text-[13px] font-medium">{category.name}</div>
                  <div className="text-[12.5px] font-semibold text-muted-foreground">
                    {category.percentage}%
                  </div>
                </div>
                <div className="h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${category.percentage}%`,
                      backgroundColor: category.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      )}
    </div>
  );
}
