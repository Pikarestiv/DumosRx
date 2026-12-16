"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { getDayCloseSummaries } from "@/lib/db/queries/day-close-summaries";
import { queryKeys } from "@/lib/query-keys";
import { defaultReportRange, toQueryRange } from "@/lib/utils/date-range";
import { getLocalTodayDate } from "@/lib/utils";
import type { DateRangeValue } from "@/components/ui/date-range-picker";

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function parseDayParam(value: string | null, today: string): string | null {
  if (!value || !DAY_PATTERN.test(value)) return null;
  return value <= today ? value : null;
}

export type DailyCloseView = { mode: "day"; day: string } | { mode: "list" };

export function resolveDailyCloseView(params: URLSearchParams, today: string): DailyCloseView {
  if (params.get("view") === "days") return { mode: "list" };
  return { mode: "day", day: parseDayParam(params.get("day"), today) ?? today };
}

export function dailyCloseHref(target: { day: string } | "list", today: string): string {
  if (target === "list") return "/reports?tab=daily_close&view=days";
  return target.day === today ? "/reports?tab=daily_close" : `/reports?tab=daily_close&day=${target.day}`;
}

export function useDayCloses() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const today = getLocalTodayDate();
  const view = resolveDailyCloseView(new URLSearchParams(searchParams.toString()), today);
  const selectedDay = view.mode === "day" ? view.day : null;
  const [range, setRange] = useState<DateRangeValue>(() => defaultReportRange());

  const { from, to } = toQueryRange({ from: range.from, to: range.to ?? today });
  const queryFrom = from ?? new Date(0).toISOString();
  const queryTo = to as string;
  const summaries = useQuery({
    ...queryKeys.dailyClose.summaries(queryFrom, queryTo),
    queryFn: () => getDayCloseSummaries(queryFrom, queryTo),
    enabled: !selectedDay,
  });

  const selectDay = (day: string | null) => {
    router.push(dailyCloseHref(day ? { day } : "list", today), { scroll: false });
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
