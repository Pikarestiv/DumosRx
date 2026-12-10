"use client";

import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { format, subDays } from "date-fns";
import type { DateRangeValue } from "@/components/ui/date-range-picker";
import { getActivityLog, getDistinctActivityUsers } from "@/lib/db/queries/activity-log";
import type { ActivityKind } from "@/lib/activity-kinds";
import { genericFuzzySearch } from "@/lib/utils/search";
import { toQueryRange } from "@/lib/utils/date-range";
import { queryKeys } from "@/lib/query-keys";
import type { AuditLogRow } from "@/lib/types/audit-log";

export const ACTIVITY_PAGE_SIZE = 25;
const SEARCH_FETCH_CAP = 2000;
const STAFF_TABLE = "users";

export function lastSevenDays(today = new Date()): DateRangeValue {
  return { from: format(subDays(today, 6), "yyyy-MM-dd"), to: format(today, "yyyy-MM-dd") };
}

/** restrictToStaff keeps callers without view_activity_log on the staff-account changes they could always see. */
export function useStaffActivityLog({ restrictToStaff }: { restrictToStaff: boolean }) {
  const [search, setSearchState] = useState("");
  const [kind, setKindState] = useState<ActivityKind | "all">("all");
  const [userId, setUserIdState] = useState("all");
  const [dateRange, setDateRangeState] = useState<DateRangeValue>(() => lastSevenDays());
  const [visible, setVisible] = useState(ACTIVITY_PAGE_SIZE);

  const resetting = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setVisible(ACTIVITY_PAGE_SIZE);
  };

  const isSearching = search.trim().length > 0;
  const baseFilters = {
    tableName: restrictToStaff ? STAFF_TABLE : undefined,
    kind: restrictToStaff || kind === "all" ? undefined : kind,
    userId: userId === "all" ? undefined : userId,
    ...toQueryRange(dateRange),
  };

  const pagedFilters = { ...baseFilters, page: 1, pageSize: visible };
  const paged = useQuery({
    ...queryKeys.activityLog.list(JSON.stringify(pagedFilters)),
    queryFn: () => getActivityLog(pagedFilters),
    enabled: !isSearching,
    placeholderData: keepPreviousData,
  });

  const searchFilters = { ...baseFilters, page: 1, pageSize: SEARCH_FETCH_CAP };
  const searched = useQuery({
    ...queryKeys.activityLog.list(JSON.stringify({ ...baseFilters, forSearch: true })),
    queryFn: () => getActivityLog(searchFilters),
    enabled: isSearching,
  });

  const { data: people = [] } = useQuery({
    ...queryKeys.activityLog.users(restrictToStaff ? STAFF_TABLE : undefined),
    queryFn: () => getDistinctActivityUsers(restrictToStaff ? STAFF_TABLE : undefined),
  });

  const matches = useMemo(
    () =>
      isSearching && searched.data
        ? genericFuzzySearch(search, searched.data.rows, ["action", "user_name", "table_name"]).results
        : ([] as AuditLogRow[]),
    [isSearching, searched.data, search],
  );

  const rows = isSearching ? matches.slice(0, visible) : paged.data?.rows ?? [];
  const total = isSearching ? matches.length : paged.data?.total ?? 0;

  return {
    rows,
    total,
    people,
    isLoading: isSearching ? searched.isLoading : paged.isLoading,
    hasMore: rows.length < total,
    loadMore: () => setVisible((n) => n + ACTIVITY_PAGE_SIZE),
    search,
    setSearch: resetting(setSearchState),
    kind,
    setKind: resetting(setKindState),
    userId,
    setUserId: resetting(setUserIdState),
    dateRange,
    setDateRange: resetting(setDateRangeState),
  };
}
