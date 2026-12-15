"use client";

import { Card } from "@/components/ui/card";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { MonthlySalesDataPoint } from "@/lib/types/analytics";
import type { DailySalesPoint } from "@/lib/utils/daily-sales-series";
import { getCurrencySymbol, isCfaSuffixCurrency } from "@/lib/utils";
import { useStore } from "@/lib/context/store-context";

const BAR_COLOR = "#2054E0";

interface SalesTrendCardProps {
  monthlySalesData: MonthlySalesDataPoint[];
  dailySalesData: DailySalesPoint[] | null;
}

export function SalesTrendCard({ monthlySalesData, dailySalesData }: SalesTrendCardProps) {
  const { storeProfile } = useStore();
  const currencySymbol = getCurrencySymbol(storeProfile?.currency);
  const currencyIsSuffix = isCfaSuffixCurrency(storeProfile?.currency);
  const daily = dailySalesData !== null;
  const hasDailySales = daily && dailySalesData.some((point) => point.total > 0);

  const formatTick = (value: number) =>
    currencyIsSuffix
      ? `${(value / 1000).toFixed(0)}k ${currencySymbol}`
      : `${currencySymbol}${(value / 1000).toFixed(0)}k`;

  return (
    <Card className="p-5 border shadow-sm rounded-2xl">
      <div>
        <div className="text-[14.5px] font-semibold mb-0.5">
          {daily ? "Sales over time" : "Revenue Trend"}
        </div>
        <div className="text-[12px] text-muted-foreground">
          {daily
            ? "Gross sales each day, before refunds"
            : "Monthly revenue after VAT and refunds. Pick 92 days or fewer to see each day."}
        </div>
      </div>

      {daily && !hasDailySales ? (
        <p className="h-[180px] flex items-center justify-center text-center text-[13px] text-muted-foreground px-6">
          No sales in this period. Pick a longer period, or check that this device has synced.
        </p>
      ) : (
        <div className="h-[180px] w-full">
          <ChartContainer
            config={{
              revenue: { label: "Revenue", color: BAR_COLOR },
              total: { label: "Gross sales", color: BAR_COLOR },
            }}
            className="h-full w-full"
          >
            <BarChart data={daily ? dailySalesData : monthlySalesData}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis
                dataKey={daily ? "label" : "month"}
                axisLine={false}
                tickLine={false}
                minTickGap={16}
                tick={{ fill: "#94a3b8", fontSize: 11 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#94a3b8", fontSize: 11 }}
                tickFormatter={formatTick}
              />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey={daily ? "total" : "revenue"} fill={BAR_COLOR} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartContainer>
        </div>
      )}
    </Card>
  );
}
