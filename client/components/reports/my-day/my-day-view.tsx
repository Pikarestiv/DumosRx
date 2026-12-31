"use client";

import { useMemo, useRef, useState } from "react";
import { addDays, format } from "date-fns";
import { ChevronLeft, ChevronRight, MessageCircle, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { TransactionDetailsDialog } from "@/components/pos/transaction-details-dialog";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { useDailyCloseData } from "@/lib/hooks/use-daily-close-data";
import { useReportFreshness } from "@/lib/hooks/use-report-freshness";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { getLocalTodayDate } from "@/lib/utils";
import { formatDateSafe, parseLocalDateOnly } from "@/lib/utils/date-utils";
import { buildMyDayMessage, myDayWhatsAppLink } from "@/lib/utils/my-day-summary";
import { printNode } from "@/lib/utils/print-node";
import { formatReportMoney, shortReceiptNumber } from "@/lib/utils/report-cell-format";
import { cashPaidOut } from "@/lib/utils/daily-close-breakdown";
import { daySalesTotals, type PaymentBucket } from "@/lib/utils/sale-payment-parts";
import type { Sale } from "@/lib/types/sale";
import { DailyCloseSyncNote } from "../daily-close/daily-close-sync-note";
import { DayBarCard, DayMetricGrid } from "../daily-close/day-metric-grid";
import { FigureBreakdownModal } from "../daily-close/figure-breakdown-modal";
import { CASH_EXPECTED_FLOAT_NOTE, CASH_EXPECTED_HOW, CASH_EXPECTED_SUB, METHOD_TOTALS_NOTE } from "@/lib/utils/daily-close-breakdown";
import { dayLabel } from "../daily-close/day-close-rows";
import { ReportFreshnessNote } from "../report-freshness-note";

const METHODS: [Exclude<PaymentBucket, "other">, string][] = [
  ["cash", "Cash"],
  ["transfer", "Transfer"],
  ["card", "POS / Card"],
  ["credit", "On credit"],
];

export function MyDayView({ initialDay }: { initialDay: string }) {
  const { user } = useAuth();
  const { storeProfile } = useStore();
  const displayName = useDisplayName();
  const freshness = useReportFreshness();
  const today = getLocalTodayDate();
  const [day, setDay] = useState(initialDay);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [cashOpen, setCashOpen] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);
  const data = useDailyCloseData(day, false, user?.id, !!user?.id);
  const money = (n: number) => formatReportMoney(n, data.currencyCode);
  const staffName = user ? `${user.first_name} ${user.last_name ?? ""}`.trim() : "Me";
  const { salesToday } = data;

  const { byMethod, total } = useMemo(() => daySalesTotals(salesToday), [salesToday]);

  const message = buildMyDayMessage(
    {
      staffName,
      storeName: storeProfile?.name ?? "Store",
      day,
      sales: salesToday.length,
      total,
      byMethod,
      refunds: data.aggregatedTotals.refunds,
      cash: data.netCashBreakdown,
    },
    money,
  );

  const shift = (days: number) => setDay(format(addDays(parseLocalDateOnly(day), days), "yyyy-MM-dd"));
  const handlePrint = () => {
    if (!printRef.current) return;
    printNode(printRef.current).catch(() => toast.error("Couldn't open the print dialog. Please try again."));
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-bold">{dayLabel(day)}</h2>
          <p className="text-[13px] text-muted-foreground">
            {day === today ? "Today · still selling · " : ""}Your sales only · {staffName}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Previous day" onClick={() => shift(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <DatePickerInput value={day} onChange={(value) => value && setDay(value)} disableFuture ariaLabel="Pick a day" className="w-40" />
          <Button variant="outline" size="icon" aria-label="Next day" disabled={day >= today} onClick={() => shift(1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </header>
      <DailyCloseSyncNote />
      <ReportFreshnessNote freshness={freshness} />

      <div ref={printRef} className="space-y-4">
        <DayMetricGrid
          metrics={[
            { key: "total", label: "Your sales", value: money(total), sub: `${salesToday.length} sale${salesToday.length === 1 ? "" : "s"}` },
            ...METHODS.map(([key, label]) => ({
              key,
              label,
              value: money(byMethod[key]),
              sub: key === "credit" ? "still owed by customers" : key === "cash" ? "includes the cash part of split sales" : "paid this way",
              tone: key === "credit" && byMethod.credit > 0 ? ("credit" as const) : undefined,
            })),
            { key: "refunds", label: "Refunds", value: money(data.aggregatedTotals.refunds), sub: "on your sales" },
            { key: "paidOut", label: "Paid out", value: money(cashPaidOut(data.netCashBreakdown)), sub: "expenses and stock paid from the drawer" },
            { key: "drawer", label: "Cash from your sales", value: money(data.netCashExpected), sub: CASH_EXPECTED_SUB, onOpen: () => setCashOpen(true) },
          ]}
        />
        <p className="text-[12.5px] text-muted-foreground">{METHOD_TOTALS_NOTE}</p>
        <p className="rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-[12.5px] text-muted-foreground">
          What should be in your drawer is your opening float plus {money(data.netCashExpected)}. DumosRx doesn&apos;t record
          floats yet, so add yours when you count.
        </p>
        <DayBarCard title="How customers paid" format={money} items={METHODS.map(([key, label]) => ({ label, value: byMethod[key] }))} />
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h3 className="text-[14px] font-semibold mb-2">Your sales on this day</h3>
          {salesToday.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">You didn&apos;t sell anything on this day.</p>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {salesToday.map((sale) => (
                <li key={sale.id}>
                  <button type="button" onClick={() => setSelectedSale(sale)} className="flex w-full items-start justify-between gap-3 py-2.5 text-left text-[13px] hover:bg-muted/40">
                    <span className="min-w-0">
                      <span className="block truncate">{sale.item_names ? displayName(sale.item_names.replace(/\|\|/g, ", ")) : "Sale"}</span>
                      <span className="text-[12px] text-muted-foreground">
                        {formatDateSafe(sale.transaction_date, "HH:mm", "")} · {shortReceiptNumber(sale.transaction_number)}
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{money(sale.total_amount)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" className="gap-2" onClick={handlePrint}>
          <Printer className="h-4 w-4" />
          Print
        </Button>
        <Button asChild className="gap-2">
          <a href={myDayWhatsAppLink(message)} target="_blank" rel="noopener noreferrer">
            <MessageCircle className="h-4 w-4" />
            Send to owner on WhatsApp
          </a>
        </Button>
      </div>
      <FigureBreakdownModal
        open={cashOpen}
        onOpenChange={setCashOpen}
        title="Cash from your sales"
        description="The cash your sales on this day should have left in your drawer."
        breakdown={data.netCashBreakdown}
        totalLabel="Cash from your sales"
        footnote={`${CASH_EXPECTED_FLOAT_NOTE} ${CASH_EXPECTED_HOW}`}
        currencyCode={data.currencyCode}
      />
      <TransactionDetailsDialog sale={selectedSale} open={!!selectedSale} onOpenChange={(open) => !open && setSelectedSale(null)} />
    </div>
  );
}
