import { useQuery } from "@tanstack/react-query";
import { getPayablesDueSummary } from "@/lib/db/queries/payables";
import { useLocalDay } from "@/lib/hooks/use-local-day";
import { queryKeys } from "@/lib/query-keys";

export function usePayablesDue(viewerId?: string, enabled = true) {
  const day = useLocalDay();
  const { data } = useQuery({
    ...queryKeys.payables.dueSummary(viewerId, day),
    queryFn: () => getPayablesDueSummary(viewerId),
    enabled,
    refetchInterval: 60 * 60 * 1000,
  });
  return data;
}
