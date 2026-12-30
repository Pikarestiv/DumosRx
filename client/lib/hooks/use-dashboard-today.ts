"use client";

import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { getDailyCloseData } from "@/lib/db/queries/sales";
import { useDailyCloseData } from "@/lib/hooks/use-daily-close-data";
import { useLocalDay } from "@/lib/hooks/use-local-day";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { queryKeys } from "@/lib/query-keys";
import { cashPaidOut } from "@/lib/utils/daily-close-breakdown";
import { daySalesTotals, type PaymentBucket } from "@/lib/utils/sale-payment-parts";
import { profitMargin } from "@/lib/utils/sale-line-profit";

export interface DashboardToday {
  isLoaded: boolean;
  scope: "store" | "own";
  currencyCode?: string;
  sales: {
    gross: number;
    refunds: number;
    afterRefunds: number;
    count: number;
    average: number;
    yesterdaySoFar: number;
    yesterdayTotal: number;
    vsYesterday: number;
  };
  payments: Record<PaymentBucket, number>;
  yesterdayPayments: Record<PaymentBucket, number> | null;
  profit: { amount: number | null; margin: number | null; uncostedProducts: number; yesterday: number | null } | null;
  cash: { expected: number; paidOut: number };
}

function startOfMinute(date: Date): Date {
  const copy = new Date(date);
  copy.setSeconds(0, 0);
  return copy;
}

export function useDashboardToday(): DashboardToday {
  const { user } = useAuth();
  const { storeType } = useStore();
  const canSeeStore = useHasPermission("view_reports");
  const canSeeCost = useHasPermission("view_financial_reports");
  const staffId = canSeeStore ? undefined : user?.id;
  const enabled = canSeeStore || !!staffId;
  const showProfit = canSeeCost && canSeeStore;

  const today = useLocalDay();
  const until = startOfMinute(addDays(new Date(), -1));
  const yesterday = format(until, "yyyy-MM-dd");

  const day = useDailyCloseData(today, showProfit, staffId, enabled, showProfit);
  const yesterdayClose = useDailyCloseData(yesterday, false, staffId, showProfit, true);
  const { data: soFar } = useQuery({
    ...queryKeys.dailyClose.data(yesterday, staffId, false, until.toISOString()),
    queryFn: () => getDailyCloseData(yesterday, storeType, staffId, { until, withItems: false }),
    enabled,
    placeholderData: keepPreviousData,
  });
  const { data: wholeDaySales } = useQuery({
    ...queryKeys.dailyClose.data(yesterday, staffId, false),
    queryFn: () => getDailyCloseData(yesterday, storeType, staffId, { withItems: false }),
    enabled: enabled && !showProfit,
  });
  const wholeDay = showProfit ? (yesterdayClose.isLoaded ? yesterdayClose.salesToday : undefined) : wholeDaySales?.salesToday;

  const totals = useMemo(() => daySalesTotals(day.salesToday), [day.salesToday]);
  const yesterdaySoFar = useMemo(() => daySalesTotals(soFar?.salesToday ?? []).total, [soFar]);
  const yesterdayTotals = useMemo(() => daySalesTotals(wholeDay ?? []), [wholeDay]);

  const refunds = day.aggregatedTotals.refunds;
  return {
    isLoaded: day.isLoaded,
    scope: staffId ? "own" : "store",
    currencyCode: day.currencyCode,
    sales: {
      gross: totals.total,
      refunds,
      afterRefunds: day.aggregatedTotals.total,
      count: totals.count,
      average: totals.count > 0 ? totals.total / totals.count : 0,
      yesterdaySoFar,
      yesterdayTotal: yesterdayTotals.total,
      vsYesterday: totals.total - yesterdaySoFar,
    },
    payments: totals.byMethod,
    yesterdayPayments: wholeDay ? yesterdayTotals.byMethod : null,
    profit: showProfit
      ? {
          amount: day.totalProfit,
          margin: profitMargin(day.totalProfit, day.costedNetSales),
          uncostedProducts: day.uncostedProductCount,
          yesterday: yesterdayClose.salesToday.length > 0 ? yesterdayClose.totalProfit : null,
        }
      : null,
    cash: { expected: day.netCashExpected, paidOut: cashPaidOut(day.netCashBreakdown) },
  };
}
