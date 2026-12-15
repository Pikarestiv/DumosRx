import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getDailySalesTotals, type SalesFilters } from "@/lib/db/queries/reports";
import { queryKeys } from "@/lib/query-keys";
import { buildDailySeries, type DailySalesPoint } from "@/lib/utils/daily-sales-series";

export function useDailySalesData(
  from: string,
  to: string,
  filters?: SalesFilters,
  enabled = true,
): DailySalesPoint[] | null {
  const fitsDaily = useMemo(() => buildDailySeries(from, to, []) !== null, [from, to]);
  const { data } = useQuery({
    ...queryKeys.bi.dailySales(from, to, filters?.staffId, filters?.paymentMethod),
    queryFn: () => getDailySalesTotals(from, to, filters),
    enabled: enabled && fitsDaily,
  });
  return useMemo(() => (fitsDaily ? buildDailySeries(from, to, data ?? []) : null), [fitsDaily, from, to, data]);
}
