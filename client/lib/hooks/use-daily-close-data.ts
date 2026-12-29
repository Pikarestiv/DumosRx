import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useStore } from "@/lib/context/store-context";
import { getDailyCloseData } from "@/lib/db/queries/sales";
import { getPaymentAccounts } from "@/lib/db/queries/setup";
import { getCashExpensesForDate } from "@/lib/db/queries/finance";
import { queryKeys } from "@/lib/query-keys";
import { buildNetCashBreakdown, buildProfitBreakdown } from "@/lib/utils/daily-close-breakdown";
import { exportDailyCloseToCSV } from "@/lib/utils/daily-close-csv";
import { profitIsKnown } from "@/lib/utils/sale-line-profit";
import { daySalesTotals, saleAccountParts } from "@/lib/utils/sale-payment-parts";
import { drawerCashForDay } from "@/lib/utils/daily-close-drawer";
import { useDailyCloseProfitAfterExpenses } from "@/lib/hooks/use-daily-close-profit-after-expenses";
import type { PaymentAccount } from "@/lib/types/payment-account";

export function useDailyCloseData(reportDate: string, showProfit = true, userId?: string, enabled = true, withItems = true) {
  const { storeProfile, storeType } = useStore();
  const currencyCode = storeProfile?.currency;

  const { data: dailyCloseData } = useQuery({
    ...queryKeys.dailyClose.data(reportDate, userId, withItems),
    queryFn: () => getDailyCloseData(reportDate, storeType, userId, { withItems }),
    enabled,
  });

  const salesToday = useMemo(() => dailyCloseData?.salesToday || [], [dailyCloseData?.salesToday]);
  const itemsToday = useMemo(() => dailyCloseData?.itemsToday || [], [dailyCloseData?.itemsToday]);
  const returnsToday = useMemo(() => dailyCloseData?.returnsToday || [], [dailyCloseData?.returnsToday]);
  const returnItemsToday = useMemo(() => dailyCloseData?.returnItemsToday || [], [dailyCloseData?.returnItemsToday]);

  const { data: cashExpenses = 0 } = useQuery({
    ...queryKeys.dailyClose.cashExpenses(reportDate, userId),
    queryFn: () => getCashExpensesForDate(reportDate, userId),
    enabled,
  });

  const { data: paymentAccountsData } = useQuery({
    ...queryKeys.paymentAccounts.all(),
    queryFn: () => getPaymentAccounts()
  });

  const paymentAccounts = useMemo(() => paymentAccountsData || [], [paymentAccountsData]);

  const { aggregatedTotals, profitBreakdown, uncostedRevenue, uncostedProductCount, profitKnown, cashSales, cashRefunds, topSellingMeds } = useMemo(() => {
    const { byMethod, total: grossSales } = daySalesTotals(salesToday);
    const refunds = returnsToday.reduce((sum, ret) => sum + ret.total_refunded, 0);
    const totals = {
      ...byMethod,
      total: grossSales - refunds,
      refunds,
      cardAccounts: {} as Record<string, { name: string; total: number }>,
      transferAccounts: {} as Record<string, { name: string; total: number }>,
    };
    for (const part of salesToday.flatMap(saleAccountParts)) {
      const bucket = part.method === "card" ? totals.cardAccounts : totals.transferAccounts;
      const key = part.accountId || "uncategorized";
      const name = key === "uncategorized"
        ? `Uncategorized ${part.method === "card" ? "Card" : "Transfer"}`
        : (paymentAccounts.find((a: PaymentAccount) => a.id === key)?.name || "Unknown Account");
      bucket[key] = { name, total: (bucket[key]?.total ?? 0) + part.amount };
    }
    const drawer = drawerCashForDay(salesToday, returnsToday);

    const salesById = new Map(salesToday.map((s) => [s.id, s]));
    let refundedTaxToday = 0;
    for (const ret of returnsToday) {
      const originalSale = salesById.get(ret.sale_id);
      if (originalSale && originalSale.total_amount) {
        refundedTaxToday += (ret.total_refunded * (originalSale.tax_amount || 0)) / originalSale.total_amount;
      }
    }

    // Calculate top sellers & profit
    let totalCostPrice = 0;
    let uncostedSales = 0;
    const uncostedProducts = new Set<string>();
    const itemMap: Record<
      string,
      { name: string; quantity: number; revenue: number }
    > = {};

    itemsToday.forEach((item) => {
      const cost = item.cost_price ?? item.med_cost_price;
      if (cost == null) {
        uncostedSales += item.total_price;
        uncostedProducts.add(item.product_id);
      }
      else totalCostPrice += cost * item.quantity;

      if (!itemMap[item.product_id]) {
        itemMap[item.product_id] = {
          name: item.product_name || "Unknown",
          quantity: 0,
          revenue: 0,
        };
      }
      itemMap[item.product_id].quantity += item.quantity;
      itemMap[item.product_id].revenue += item.total_price;
    });

    returnItemsToday.forEach((item) => {
      if (item.exact_cost_price === null) {
        uncostedSales = Math.max(0, uncostedSales - item.subtotal);
        return;
      }
      const cost = item.cost_price ?? item.exact_cost_price ?? item.med_cost_price ?? 0;
      totalCostPrice -= cost * item.quantity;
    });

    // Revenue already includes any reseller markup (it's part of the sale's selling price), so once that commission/markup has actually been paid…
    // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-daily-close-data-ts-L243
    const redeemedResellerPayouts = salesToday.reduce(
      (sum, sale) =>
        sum +
        (sale.is_reseller_sale && sale.reseller_commission_redeemed
          ? Math.max(0, (sale.reseller_commission_redeemed_amount || 0) - (sale.reseller_commission_owed_back || 0))
          : 0),
      0,
    );

    // VAT/tax collected on the government's behalf is a liability, not profit, so it's backed out of the day's revenue.
    // Rationale: docs/CLIENT_LIB_COMMENTS.md#line-hooks-use-daily-close-data-ts-L257
    const totalTaxToday =
      salesToday.reduce((sum, sale) => sum + (sale.tax_amount || 0), 0) -
      refundedTaxToday;

    const topMeds = Object.values(itemMap)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5);

    return {
      aggregatedTotals: totals,
      profitBreakdown: buildProfitBreakdown({
        grossSales,
        refunds: totals.refunds,
        tax: totalTaxToday,
        costOfGoods: totalCostPrice,
        resellerPayouts: redeemedResellerPayouts,
        uncostedSales,
      }),
      uncostedRevenue: uncostedSales,
      uncostedProductCount: uncostedProducts.size,
      profitKnown: profitIsKnown(grossSales - totals.refunds - totalTaxToday, uncostedSales),
      cashSales: drawer.cashSales,
      cashRefunds: drawer.cashRefunds,
      topSellingMeds: topMeds,
    };
  }, [salesToday, itemsToday, returnsToday, returnItemsToday, paymentAccounts]);

  const spotSourcingCashPayouts = useMemo(() => {
    return salesToday.reduce((sum, sale) => {
      if (!sale.payment_details) return sum;
      try {
        const details =
          typeof sale.payment_details === "string"
            ? JSON.parse(sale.payment_details)
            : sale.payment_details;
        const spotItems = details?.spot_sourcing || [];
        const saleSpotCost = spotItems.reduce(
          (iSum: number, item: { payment_source?: string; unit_cost?: number; quantity?: number }) => {
            if (item.payment_source === "cash_drawer" || item.payment_source === "till_drawer") {
              return iSum + (Number(item.unit_cost) || 0) * (Number(item.quantity) || 1);
            }
            return iSum;
          },
          0,
        );
        return sum + saleSpotCost;
      } catch {
        return sum;
      }
    }, 0);
  }, [salesToday]);

  const netCashBreakdown = useMemo(
    () =>
      buildNetCashBreakdown({
        cashSales,
        cashRefunds,
        cashExpenses,
        spotSourcingPayouts: spotSourcingCashPayouts,
        reportDate,
      }),
    [cashSales, cashRefunds, cashExpenses, spotSourcingCashPayouts, reportDate],
  );
  const profitAfterExpensesBreakdown = useDailyCloseProfitAfterExpenses(reportDate, profitBreakdown, showProfit);
  const totalProfit = profitKnown ? profitBreakdown.total : null;
  const profitAfterExpenses = profitKnown ? profitAfterExpensesBreakdown.total : null;
  const netCashExpected = netCashBreakdown.total;

  const exportToCSV = () => {
    exportDailyCloseToCSV({
      aggregatedTotals,
      cashExpenses,
      cashBeforeExpenses: cashSales - cashRefunds,
      netCashExpected,
      showProfit,
      totalProfit,
      profitAfterExpenses,
      topSellingMeds,
    });
  };

  return {
    isLoaded: dailyCloseData !== undefined,
    currencyCode,
    salesToday,
    returnsToday,
    aggregatedTotals,
    cashExpenses,
    totalProfit,
    profitAfterExpenses,
    netCashExpected,
    profitBreakdown,
    profitAfterExpensesBreakdown,
    netCashBreakdown,
    topSellingMeds,
    uncostedRevenue,
    uncostedProductCount,
    profitKnown,
    exportToCSV,
  };
}
