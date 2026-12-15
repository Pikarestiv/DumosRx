"use client";

import { ArrowLeft, CalendarDays, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { EmptyState } from "@/components/ui/empty-state";
import { useStore } from "@/lib/context/store-context";
import { useDayCloses } from "@/lib/hooks/use-day-closes";
import { useReportFreshness } from "@/lib/hooks/use-report-freshness";
import { getLocalTodayDate } from "@/lib/utils";
import { DailyCloseReport } from "../daily-close-report";
import { ReportFreshnessNote } from "../report-freshness-note";
import { ReportSummaryStrip } from "../report-summary-strip";
import { DayCloseRows } from "./day-close-rows";

export function DayClosesView() {
  const { storeProfile } = useStore();
  const freshness = useReportFreshness();
  const { range, setRange, selectedDay, selectDay, days, isLoading } = useDayCloses();

  if (selectedDay) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" className="-ml-2 gap-1.5" onClick={() => selectDay(null)}>
          <ArrowLeft className="h-4 w-4" />
          All days
        </Button>
        <DailyCloseReport reportDate={selectedDay} />
      </div>
    );
  }

  const sum = (pick: (d: (typeof days)[number]) => number) => days.reduce((total, d) => total + pick(d), 0);

  return (
    <section
      aria-labelledby="day-closes-title"
      className="lg:bg-white lg:dark:bg-slate-900 lg:rounded-3xl lg:border lg:border-slate-200 lg:dark:border-slate-800 lg:shadow-sm"
    >
      <header className="space-y-3 pb-4 lg:px-6 lg:pt-5">
        <div>
          <h2 id="day-closes-title" className="font-serif text-xl font-bold leading-tight">Day closes</h2>
          <p className="text-[13px] text-muted-foreground mt-0.5">
            Each day&apos;s sales, cash taken and refunds. Open a day for its full summary: payments by method and account, cash expected, refunds and top products.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <DateRangePicker value={range} onChange={setRange} className="w-full sm:w-auto" />
          <Button variant="outline" size="sm" onClick={() => selectDay(getLocalTodayDate())}>
            Open today
          </Button>
        </div>
        <ReportFreshnessNote freshness={freshness} />
      </header>

      {days.length > 0 && (
        <ReportSummaryStrip
          currencyCode={storeProfile?.currency}
          items={[
            { label: "Days with activity", value: days.length, format: "count" },
            { label: "Sales", value: sum((d) => d.totalSales), format: "money" },
            { label: "Cash taken", value: sum((d) => d.cashTaken), format: "money" },
            { label: "Refunds", value: sum((d) => d.refunds), format: "money" },
          ]}
        />
      )}

      <div className="py-4 lg:px-6">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground text-[13px]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading days...
          </div>
        ) : days.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No sales or refunds in this period"
            description="Pick a longer period, or check that this device has synced. Sales from tills that haven't synced aren't counted."
          />
        ) : (
          <DayCloseRows days={days} currencyCode={storeProfile?.currency} onOpen={selectDay} />
        )}
      </div>
    </section>
  );
}
