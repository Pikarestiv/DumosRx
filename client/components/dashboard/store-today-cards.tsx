"use client";

import { ArrowDown, ArrowUp, Banknote, Box, TrendingUp } from "lucide-react";
import type { DashboardToday } from "@/lib/hooks/use-dashboard-today";
import { useStockBatchStats } from "@/lib/hooks/use-stock-batch-stats";
import { formatCompactCurrency, formatMetricCurrency } from "@/lib/utils";
import { PROFIT_MARGIN_FORMULA, profitMarginLabel } from "@/lib/utils/sale-line-profit";
import { PaymentSplitCard } from "./payment-split-card";
import { TodayStatCard } from "./today-stat-card";

export const DAILY_CLOSE_TODAY = "/reports?tab=daily_close";
export const INVENTORY_VALUATION = "/reports?tab=reports&report=stock_batches";

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function SalesLines({ today, money }: { today: DashboardToday; money: (n: number) => string }) {
  const { gross, refunds, count, average, yesterdaySoFar, yesterdayTotal, vsYesterday } = today.sales;
  if (count === 0) {
    return <span>{yesterdayTotal > 0 ? `Yesterday: ${money(yesterdayTotal)}` : "No sales yet today"}</span>;
  }
  const ahead = vsYesterday > 0;
  return (
    <>
      {yesterdaySoFar > 0 && vsYesterday !== 0 && (
        <span className={ahead ? "flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400" : "flex items-center gap-1"}>
          {ahead ? <ArrowUp aria-hidden="true" className="h-3.5 w-3.5" /> : <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />}
          {money(Math.abs(vsYesterday))} {ahead ? "ahead of" : "behind"} yesterday
        </span>
      )}
      <span>
        {plural(count, "sale", "sales")} · {refunds > 0 ? `${money(refunds)} refunded` : `${money(gross > 0 ? average : 0)} average`}
      </span>
    </>
  );
}

export function ProfitLines({ profit, refunded, empty, money }: { profit: NonNullable<DashboardToday["profit"]>; refunded: boolean; empty: boolean; money: (n: number) => string }) {
  const uncosted = profit.uncostedProducts;
  if (empty && profit.yesterday !== null) return <span>Yesterday: {money(profit.yesterday)}</span>;
  return (
    <>
      {profit.margin !== null && (
        <span title={PROFIT_MARGIN_FORMULA}>
          {profitMarginLabel(profit.margin, refunded)}
          <span className="sr-only">: {PROFIT_MARGIN_FORMULA}</span>
        </span>
      )}
      <span className="hidden sm:block">Before expenses</span>
      {uncosted > 0 && <span>Leaves out {plural(uncosted, "item", "items")} with no cost price</span>}
    </>
  );
}

function StockValueCard({ currency }: { currency?: string }) {
  const stats = useStockBatchStats();
  const atCost = stats.totalStockBatchValue > 0;
  const value = atCost ? stats.totalStockBatchValue : stats.totalRetailValue;
  return (
    <TodayStatCard
      label="Stock value"
      icon={Box}
      tone="blue"
      value={stats.loading ? null : formatCompactCurrency(value, currency)}
      amount={value}
      href={INVENTORY_VALUATION}
      className="lg:flex-[1_1_13rem]"
      lines={
        <>
          <span>
            {atCost ? "At cost" : "At selling price"}
            {atCost && stats.totalRetailValue > 0 && (
              <span className="hidden sm:inline">. Sells for {formatCompactCurrency(stats.totalRetailValue, currency)}</span>
            )}
          </span>
          <span className="hidden sm:block">{plural(stats.activeProducts, "product", "products")}</span>
        </>
      }
    />
  );
}

export function StoreTodayCards({ today, currency }: { today: DashboardToday; currency?: string }) {
  const money = (n: number) => formatMetricCurrency(n, currency);
  const loaded = today.isLoaded;
  const { profit } = today;

  return (
    <section aria-label="Today" className="grid grid-cols-2 gap-3 sm:gap-4 lg:flex lg:flex-wrap">
      <TodayStatCard
        label="Sales today"
        icon={Banknote}
        tone="emerald"
        value={loaded ? money(today.sales.gross) : null}
        amount={today.sales.gross}
        href={DAILY_CLOSE_TODAY}
        lines={<SalesLines today={today} money={money} />}
        barsOnPhone
        className="col-span-2 lg:flex-[1_1_13rem]"
      />
      {profit && (
        <TodayStatCard
          label="Profit today"
          icon={TrendingUp}
          tone="amber"
          value={loaded ? (profit.amount === null ? "Not known" : money(profit.amount)) : null}
          amount={profit.amount ?? 0}
          href={DAILY_CLOSE_TODAY}
          lines={<ProfitLines profit={profit} refunded={today.sales.refunds > 0} empty={today.sales.count === 0} money={money} />}
          className="lg:flex-[1_1_13rem]"
        />
      )}
      {profit && <StockValueCard currency={currency} />}
      <PaymentSplitCard
        payments={loaded ? today.payments : null}
        yesterday={today.yesterdayPayments}
        href={DAILY_CLOSE_TODAY}
        format={money}
        className="col-span-2 lg:flex-[2_1_22rem]"
      />
    </section>
  );
}
