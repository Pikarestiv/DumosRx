"use client";

import { MetricCard } from "@/components/ui/metric-card";
import {
  Wallet,
  TrendingDown,
  Calendar,
  Package,
  ShoppingBag,
} from "lucide-react";

import { describeStockValue } from "@/lib/utils/stock-value-display";
import { useStore } from "@/lib/context/store-context";
import { useStockMoM } from "@/lib/hooks/use-analytics";
import { useMyTodaySales } from "@/lib/hooks/use-my-today-sales";
import { HorizontalScrollFade } from "@/components/ui/scroll-fade";
import { expiryWarningDays } from "@/lib/utils/expiry-warning-days";

interface StockBatchMetricsProps {
  stock_batchValue: number;
  retailValue?: number;
  totalProducts: number;
  lowStockCount: number;
  expiringCount: number;
  activeCategories: number;
  formatCurrency: (amount: number) => string;
}

export function StockBatchMetrics({
  stock_batchValue,
  retailValue = 0,
  totalProducts,
  lowStockCount,
  expiringCount,
  activeCategories,
  formatCurrency,
}: StockBatchMetricsProps) {
  const { storeProfile } = useStore();
  const { data: momData } = useStockMoM();
  const { isCashier, totalToday } = useMyTodaySales();
  const expiryDays = expiryWarningDays(storeProfile);
  const stockValue = describeStockValue(stock_batchValue, retailValue, formatCurrency);

  return (
    <div className="-mx-4 sm:mx-0 px-4 sm:px-0">
      <HorizontalScrollFade className="flex overflow-x-auto sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4 pb-4 sm:pb-0 touch-hide-scrollbar snap-x snap-mandatory">

        {/* Total Stock Value — cashiers don't manage inventory, so this is
         * swapped for a metric that's actually theirs: today's own sales. */}
        {isCashier ? (
          <MetricCard
            className="min-w-[180px] sm:min-w-0 snap-center shrink-0 border-border"
            title="My sales today"
            value={formatCurrency(totalToday)}
            icon={<ShoppingBag className="h-4 w-4" />}
            iconBgClass="bg-blue-50 text-blue-700"
            description="Net of refunds"
          />
        ) : (
          <MetricCard
            className="min-w-[180px] sm:min-w-0 snap-center shrink-0 border-border"
            title="Total stock value"
            value={formatCurrency(stockValue.value)}
            icon={<Wallet className="h-4 w-4" />}
            iconBgClass="bg-blue-50 text-blue-700"
            description={
              <>
                {momData && stock_batchValue > 0 && (
                  <>
                    <span className={momData.percentChange >= 0 ? "text-emerald-600" : "text-rose-600"}>
                      {momData.percentChange >= 0 ? "+" : ""}{momData.percentChange.toFixed(1)}%
                    </span> from last month{stockValue.caption ? " · " : ""}
                  </>
                )}
                {stockValue.caption}
              </>
            }
          />
        )}

        {/* All Products */}
        <MetricCard
          className="min-w-[180px] sm:min-w-0 snap-center shrink-0 border-border"
          title="All products"
          value={totalProducts}
          icon={<Package className="h-4 w-4 hover-rotate-icon" />}
          iconBgClass="bg-sky-50 text-sky-700"
          description={`Across ${activeCategories} categories`}
        />

        {/* Low Stock Items */}
        <MetricCard
          className="min-w-[180px] sm:min-w-0 snap-center shrink-0 border-amber-200/50 hover:border-amber-500/50"
          title="Low stock"
          value={lowStockCount}
          valueClassName="text-amber-700"
          icon={<TrendingDown className="h-4 w-4 hover-rotate-icon" />}
          iconBgClass="bg-amber-50 text-amber-700"
          description="At/below reorder level, incl. out of stock"
          descriptionClassName="text-amber-700/70"
        />

        {/* Expiring Soon */}
        <MetricCard
          className="min-w-[180px] sm:min-w-0 snap-center shrink-0 border-red-200/50 hover:border-red-500/50"
          title="Expiring soon"
          value={expiringCount}
          valueClassName="text-red-700"
          icon={<Calendar className="h-4 w-4" />}
          iconBgClass="bg-red-50 text-red-700"
          description={`Within ${expiryDays} days`}
          descriptionClassName="text-red-700/70"
        />
        
      </HorizontalScrollFade>
    </div>
  );
}
