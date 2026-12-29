"use client";

import { useSearchParams } from "next/navigation";
import { MyDayView } from "@/components/reports/my-day/my-day-view";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { parseDayParam } from "@/lib/hooks/use-day-closes";
import { getLocalTodayDate } from "@/lib/utils";

export default function MyDayPage() {
  const canSeeOwnDay = useHasPermission(["process_sales", "run_daily_close"]);
  const searchParams = useSearchParams();
  const today = getLocalTodayDate();
  const initialDay = parseDayParam(searchParams.get("day"), today) ?? today;

  return (
    <div className="space-y-4">
      <h1 className="sr-only">My day</h1>
      {canSeeOwnDay ? (
        <MyDayView initialDay={initialDay} />
      ) : (
        <p className="py-12 text-center text-[13px] text-muted-foreground">
          Your role doesn&apos;t include selling, so there are no sales of yours to close. Ask the store owner to turn on &ldquo;Process Sales&rdquo; for your staff group.
        </p>
      )}
    </div>
  );
}
