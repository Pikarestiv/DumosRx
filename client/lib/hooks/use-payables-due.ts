import { useQuery } from "@tanstack/react-query";
import { getPayablesDueSummary } from "@/lib/db/queries/payables";
import { queryKeys } from "@/lib/query-keys";

export function usePayablesDue(viewerId?: string, enabled = true) {
  const { data } = useQuery({
    ...queryKeys.payables.dueSummary(viewerId),
    queryFn: () => getPayablesDueSummary(viewerId),
    enabled,
    refetchInterval: 60 * 60 * 1000,
  });
  return data;
}
