"use client";

import { useQuery } from "@tanstack/react-query";
import {
  getCustomerSalesSummary,
  getSalesByHour,
  getStaffSummary,
  getStockValueAtSellingPrice,
} from "@/lib/db/queries/analytics-insights";
import { fetchLowStockReportData, fetchNearExpiryReportData } from "@/lib/db/queries/reports-extended";
import { queryKeys } from "@/lib/query-keys";
import { busiestWindows } from "@/lib/utils/analytics-insights";

export const EXPIRY_SOON_DAYS = 60;

export function useAnalyticsInsights(from: string, to: string, activeTab: string) {
  const on = (tab: string) => activeTab === tab;
  const hours = useQuery({ ...queryKeys.bi.insight("hours", from, to), queryFn: () => getSalesByHour(from, to), enabled: on("sales") });
  const customers = useQuery({ ...queryKeys.bi.insight("customers", from, to), queryFn: () => getCustomerSalesSummary(from, to), enabled: on("customers") });
  const staff = useQuery({ ...queryKeys.bi.insight("staff", from, to), queryFn: () => getStaffSummary(from, to), enabled: on("staff") });
  const restock = useQuery({ ...queryKeys.bi.insight("restock", "", ""), queryFn: fetchLowStockReportData, enabled: on("stock_batches") });
  const expiring = useQuery({ ...queryKeys.bi.insight("expiring", "", ""), queryFn: fetchNearExpiryReportData, enabled: on("stock_batches") });
  const sellingValue = useQuery({ ...queryKeys.bi.insight("sellingValue", "", ""), queryFn: getStockValueAtSellingPrice, enabled: on("stock_batches") });
  return {
    busiest: busiestWindows(hours.data ?? []),
    customerSummary: customers.data,
    staffSummary: staff.data ?? [],
    restock: restock.data ?? [],
    expiringSoon: (expiring.data ?? []).filter((row) => Number(row["Days Left"]) <= EXPIRY_SOON_DAYS),
    stockValueAtPrice: sellingValue.data ?? 0,
  };
}
