"use client";

import { useRef } from "react";
import { CalendarDays, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { EmptyState } from "@/components/ui/empty-state";
import { useStore } from "@/lib/context/store-context";
import { useDayCloses } from "@/lib/hooks/use-day-closes";
import { useReportFreshness } from "@/lib/hooks/use-report-freshness";
import { getLocalTodayDate } from "@/lib/utils";
import { METHOD_TOTALS_NOTE } from "@/lib/utils/daily-close-breakdown";
import { ReportFreshnessNote } from "../report-freshness-note";
import { ReportSummaryStrip } from "../report-summary-strip";
import { DayCloseRows, dayTotals } from "./day-close-rows";
import { DayClosesActions } from "./day-closes-actions";
import { DayPage } from "./day-page";

export function DayClosesView() {
  const { storeProfile } = useStore();
  const freshness = useReportFreshness();
  const { range, setRange, selectedDay, selectDay, days, isLoading } = useDayCloses();
  const today = getLocalTodayDate();
  const printRef = useRef<HTMLDivElement>(null);

  if (selectedDay) {
    return <DayPage day={selectedDay} today={today} onDayChange={selectDay} onBack={() => selectDay(null)} />;
  }

  const totals = dayTotals(days);
  const anyActivity = days.some((d) => d.transactions > 0 || d.refunds > 0 || d.paidOut > 0);

  return (
    <section
      aria-labelledby="day-closes-title"
      className="lg:bg-white lg:dark:bg-slate-900 lg:rounded-3xl lg:border lg:border-slate-200 lg:dark:border-slate-800 lg:shadow-sm"
    >
      <header className="space-y-3 pb-4 lg:px-6 lg:pt-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="day-closes-title" className="font-serif text-xl font-bold leading-tight">Daily close</h2>
            <p className="text-[13px] text-muted-foreground mt-0.5">
              What each day took in, by payment method. {METHOD_TOTALS_NOTE} Open a day for its full summary.
            </p>
          </div>
          {anyActivity && (
            <DayClosesActions
              days={days}
              printRef={printRef}
              storeName={storeProfile?.name || "Store"}
              currencyCode={storeProfile?.currency}
            />
          )}
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <DateRangePicker value={range} onChange={setRange} className="w-full sm:w-auto" />
          <Button variant="outline" size="sm" onClick={() => selectDay(today)}>
            Back to today
          </Button>
        </div>
        <ReportFreshnessNote freshness={freshness} />
      </header>

      {anyActivity && (
        <ReportSummaryStrip
          currencyCode={storeProfile?.currency}
          items={[
            { label: `Days with sales (of ${days.length})`, value: totals.activeDays, format: "count" },
            { label: "Sales", value: totals.sales, format: "money" },
            { label: "Cash taken, before refunds", value: totals.cash, format: "money" },
            { label: "Paid out from tills", value: totals.paidOut, format: "money" },
          ]}
        />
      )}

      <div ref={printRef} className="py-4 lg:px-6">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground text-[13px]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading days...
          </div>
        ) : !anyActivity ? (
          <EmptyState
            icon={CalendarDays}
            title="No sales or refunds in this period"
            description="Pick a longer period, or check that this device has synced. Sales from tills that haven't synced aren't counted."
          />
        ) : (
          <DayCloseRows days={days} today={today} currencyCode={storeProfile?.currency} onOpen={selectDay} />
        )}
      </div>
    </section>
  );
}
