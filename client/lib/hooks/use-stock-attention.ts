"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useStore } from "@/lib/context/store-context";
import { getStockAttention, stockAttentionIds, attentionBadgeCount } from "@/lib/db/queries/stock-attention";
import { queryKeys } from "@/lib/query-keys";
import { expiryWarningDays } from "@/lib/utils/expiry-warning-days";

export function useStockAttention(enabled = true) {
  const { storeProfile } = useStore();
  const expiryDays = expiryWarningDays(storeProfile);
  const { data, isLoading } = useQuery({
    ...queryKeys.stockBatches.attention(expiryDays),
    queryFn: () => getStockAttention(expiryDays),
    enabled,
  });
  const ids = useMemo(() => stockAttentionIds(data), [data]);
  return { attention: data, ids, badgeCount: attentionBadgeCount(data), expiryDays, loading: isLoading };
}
