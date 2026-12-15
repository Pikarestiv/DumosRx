"use client";

import { useSearchParams } from "next/navigation";
import { MyDayView } from "@/components/reports/my-day/my-day-view";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { parseDayParam } from "@/lib/hooks/use-day-closes";
import { getLocalTodayDate } from "@/lib/utils";

export default function MyDayPage() {
  const canRunDailyClose = useHasPermission("run_daily_close");
  const searchParams = useSearchParams();
  const today = getLocalTodayDate();
  const initialDay = parseDayParam(searchParams.get("day"), today) ?? today;

  return (
    <div className="space-y-4">
      <h1 className="sr-only">My day</h1>
      {canRunDailyClose ? (
        <MyDayView initialDay={initialDay} />
      ) : (
        <p className="py-12 text-center text-[13px] text-muted-foreground">
          Your role doesn&apos;t include Daily Close. Ask the store owner to turn on &ldquo;Run Daily Close&rdquo; for your staff group.
        </p>
      )}
    </div>
  );
}
