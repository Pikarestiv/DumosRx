"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { format, subDays } from "date-fns";
import { getDayCloseSummaries } from "@/lib/db/queries/day-close-summaries";
import { queryKeys } from "@/lib/query-keys";
import { toQueryRange } from "@/lib/utils/date-range";
import { getLocalTodayDate } from "@/lib/utils";
import type { DateRangeValue } from "@/components/ui/date-range-picker";

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function parseDayParam(value: string | null, today: string): string | null {
  if (!value || !DAY_PATTERN.test(value)) return null;
  return value <= today ? value : null;
}

export function useDayCloses() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const today = getLocalTodayDate();
  const selectedDay = parseDayParam(searchParams.get("day"), today);
  const [range, setRange] = useState<DateRangeValue>(() => ({
    from: format(subDays(new Date(), 6), "yyyy-MM-dd"),
    to: today,
  }));

  const { from, to } = toQueryRange(range);
  const queryFrom = from ?? new Date(0).toISOString();
  const queryTo = to ?? new Date().toISOString();
  const summaries = useQuery({
    ...queryKeys.dailyClose.summaries(queryFrom, queryTo),
    queryFn: () => getDayCloseSummaries(queryFrom, queryTo),
    enabled: !selectedDay,
  });

  const selectDay = (day: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", "daily_close");
    if (day) params.set("day", day);
    else params.delete("day");
    const href = `/reports?${params.toString()}`;
    if (day) router.push(href, { scroll: false });
    else router.replace(href, { scroll: false });
  };

  return {
    range,
    setRange,
    selectedDay,
    selectDay,
    days: summaries.data ?? [],
    isLoading: summaries.isLoading && !selectedDay,
    generatedAt: summaries.dataUpdatedAt,
  };
}
