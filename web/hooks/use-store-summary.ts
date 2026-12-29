import { useMemo } from "react";
import { useAdminStoreDetail } from "@/lib/api/admin-hooks-stores";
import { toSummary } from "@/lib/admin/store-detail-summary";

export function useStoreSummary(storeId: string | null) {
  const { data } = useAdminStoreDetail(storeId);
  return useMemo(() => (data ? toSummary(data) : null), [data]);
}
