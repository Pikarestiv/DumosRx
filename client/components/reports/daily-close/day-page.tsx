"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, format } from "date-fns";
import { Button } from "@/components/ui/button";
import { TransactionDetailsDialog } from "@/components/pos/transaction-details-dialog";
import { useStore } from "@/lib/context/store-context";
import { useDailyCloseData } from "@/lib/hooks/use-daily-close-data";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useUsers } from "@/lib/hooks/queries/use-users";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { useReportFreshness } from "@/lib/hooks/use-report-freshness";
import { parseLocalDateOnly } from "@/lib/utils/date-utils";
import { formatReportMoney } from "@/lib/utils/report-cell-format";
import { salePaymentParts, type PaymentBucket } from "@/lib/utils/sale-payment-parts";
import { DAILY_CLOSE_PROFIT_AFTER_EXPENSES_LABEL, DAILY_CLOSE_PROFIT_LABEL } from "@/lib/utils/daily-close-breakdown";
import type { Sale } from "@/lib/types/sale";
import { ReportFreshnessNote } from "../report-freshness-note";
import { DailyCloseSyncNote } from "./daily-close-sync-note";
import { DailyCloseActions } from "./daily-close-actions";
import { SalesListModal } from "./sales-list-modal";
import { RefundsListModal } from "./refunds-list-modal";
import { FigureBreakdownModal } from "./figure-breakdown-modal";
import { DayBarCard, DayMetricGrid, type DayMetric } from "./day-metric-grid";
import { dayLabel } from "./day-close-rows";

const METHODS: { key: Exclude<PaymentBucket, "other">; label: string; verb: string }[] = [
  { key: "cash", label: "Cash", verb: "paid in cash" },
  { key: "transfer", label: "Transfer", verb: "by transfer" },
  { key: "card", label: "POS / Card", verb: "by card" },
  { key: "credit", label: "On credit", verb: "still owed by customers" },
];

type Breakdown = "netCash" | "profit" | "profitAfterExpenses" | null;

export function DayPage({ day, today, onDayChange, onBack }: { day: string; today: string; onDayChange: (day: string) => void; onBack: () => void }) {
  const { storeProfile } = useStore();
  const displayName = useDisplayName();
  const showProfit = useHasPermission("view_financial_reports");
  const freshness = useReportFreshness();
  const { data: users = [] } = useUsers();
  const data = useDailyCloseData(day, showProfit);
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [salesOpen, setSalesOpen] = useState(false);
  const [refundsOpen, setRefundsOpen] = useState(false);
  const [breakdown, setBreakdown] = useState<Breakdown>(null);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const printRef = useRef<HTMLDivElement>(null);
  const money = (value: number) => formatReportMoney(value, data.currencyCode);
  const shift = (days: number) => onDayChange(format(addDays(parseLocalDateOnly(day), days), "yyyy-MM-dd"));

  const { salesToday } = data;
  const { byMethod, counts, totalSales, soldBy } = useMemo(() => {
    const sums: Record<PaymentBucket, number> = { cash: 0, card: 0, transfer: 0, credit: 0, other: 0 };
    const used: Record<PaymentBucket, number> = { cash: 0, card: 0, transfer: 0, credit: 0, other: 0 };
    const staff = new Map<string, number>();
    for (const sale of salesToday) {
      const parts = salePaymentParts(sale);
      for (const key of Object.keys(parts) as PaymentBucket[]) {
        sums[key] += parts[key];
        if (parts[key] > 0) used[key] += 1;
      }
      const user = users.find((u) => u.id === sale.user_id);
      const name = user ? `${user.first_name} ${user.last_name ?? ""}`.trim() : "Unknown staff";
      staff.set(name, (staff.get(name) ?? 0) + sale.total_amount);
    }
    return {
      byMethod: sums,
      counts: used,
      totalSales: salesToday.reduce((sum, s) => sum + s.total_amount, 0),
      soldBy: Array.from(staff, ([label, value]) => ({ label, value })),
    };
  }, [salesToday, users]);

  const openSales = (filter: string) => {
    setPaymentFilter(filter);
    setSalesOpen(true);
  };
  const profitValue = (value: number | null) => (value == null ? "Unknown" : money(value));
  const salesCount = data.salesToday.length;

  const metrics: DayMetric[] = [
    { key: "sales", label: "Total sales", value: money(totalSales), sub: `${salesCount} sale${salesCount === 1 ? "" : "s"}`, onOpen: () => openSales("all") },
    ...METHODS.map((m) => ({
      key: m.key,
      label: m.label,
      value: money(byMethod[m.key]),
      sub: m.key === "credit" ? m.verb : `${counts[m.key]} ${m.verb}`,
      tone: m.key === "credit" && byMethod.credit > 0 ? ("credit" as const) : undefined,
      onOpen: () => openSales(m.key),
    })),
    { key: "refunds", label: "Refunds", value: money(data.aggregatedTotals.refunds), sub: `${data.returnsToday.length} on this day`, onOpen: () => setRefundsOpen(true) },
    { key: "cashExpected", label: "Cash expected in tills", value: money(data.netCashExpected), sub: "cash sales − refunds − paid out", onOpen: () => setBreakdown("netCash") },
    ...(showProfit
      ? [
          { key: "profit", label: DAILY_CLOSE_PROFIT_LABEL, value: profitValue(data.totalProfit), sub: "estimate", tone: "good" as const, onOpen: () => setBreakdown("profit") },
          {
            key: "profitAfter",
            label: DAILY_CLOSE_PROFIT_AFTER_EXPENSES_LABEL,
            value: profitValue(data.profitAfterExpenses),
            sub: "estimate",
            tone: data.profitAfterExpenses != null && data.profitAfterExpenses < 0 ? ("bad" as const) : ("good" as const),
            onOpen: () => setBreakdown("profitAfterExpenses"),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" className="-ml-2 gap-1.5" onClick={onBack}>
        <ArrowLeft className="h-4 w-4" />
        All days
      </Button>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-bold">{dayLabel(day)}</h2>
          <p className="text-[13px] text-muted-foreground">
            {day === today ? "Today · still selling · " : ""}All staff · {storeProfile?.name ?? "Store"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Previous day" onClick={() => shift(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="icon" aria-label="Next day" disabled={day >= today} onClick={() => shift(1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <DailyCloseActions
        exportToCSV={data.exportToCSV}
        printRef={printRef}
        pdfInput={{
          storeName: storeProfile?.name || "Store",
          reportDate: day,
          currencyCode: data.currencyCode,
          aggregatedTotals: data.aggregatedTotals,
          cashExpenses: data.cashExpenses,
          netCashExpected: data.netCashExpected,
          totalProfit: data.totalProfit,
          profitAfterExpenses: data.profitAfterExpenses,
          topSellingMeds: data.topSellingMeds.map((m) => ({ ...m, name: displayName(m.name) })),
          showProfit,
        }}
          />
        </div>
      </header>
      <DailyCloseSyncNote />
      <ReportFreshnessNote freshness={freshness} />
      <div ref={printRef} className="space-y-4">
        <p className="text-[12.5px] text-muted-foreground">Tap any number to see what&apos;s behind it.</p>
        <DayMetricGrid metrics={metrics} />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <DayBarCard title="How customers paid" format={money} items={METHODS.map((m) => ({ label: m.label, value: byMethod[m.key] })).concat([{ label: "Other or not recorded", value: byMethod.other }])} />
          <DayBarCard title="Sold by" format={money} items={soldBy} />
          <DayBarCard title="Top products" format={money} items={data.topSellingMeds.map((m) => ({ label: displayName(m.name), value: m.revenue }))} />
        </div>
      </div>
      <SalesListModal isOpen={salesOpen} onOpenChange={setSalesOpen} reportDate={day} salesToday={data.salesToday} paymentFilter={paymentFilter} setPaymentFilter={setPaymentFilter} setSelectedSale={setSelectedSale} currencyCode={data.currencyCode} />
      <RefundsListModal isOpen={refundsOpen} onOpenChange={setRefundsOpen} reportDate={day} returnsToday={data.returnsToday} setSelectedSale={setSelectedSale} currencyCode={data.currencyCode} />
      <FigureBreakdownModal
        open={breakdown === "netCash"}
        onOpenChange={(open) => !open && setBreakdown(null)}
        title="Cash expected in tills"
        description="The cash that should be in the tills from this day's trading."
        breakdown={data.netCashBreakdown}
        totalLabel="Cash expected"
        footnote="From the day's trading only; opening floats are not recorded, so they are left out. Card, transfer and credit sales never reach the drawer. Cash sales include the cash part of split payments, less any change given."
        currencyCode={data.currencyCode}
      />
      {showProfit && (
        <>
          <FigureBreakdownModal open={breakdown === "profit"} onOpenChange={(open) => !open && setBreakdown(null)} title={DAILY_CLOSE_PROFIT_LABEL} description="What this day's sales earned after the cost of the goods sold." breakdown={data.profitBreakdown} totalLabel={DAILY_CLOSE_PROFIT_LABEL} footnote="An estimate: cost uses the cost price recorded on each sale line. Expenses are not deducted here." currencyCode={data.currencyCode} />
          <FigureBreakdownModal open={breakdown === "profitAfterExpenses"} onOpenChange={(open) => !open && setBreakdown(null)} title={DAILY_CLOSE_PROFIT_AFTER_EXPENSES_LABEL} description="Profit before expenses, minus the expenses that belong to this day." breakdown={data.profitAfterExpensesBreakdown} totalLabel={DAILY_CLOSE_PROFIT_AFTER_EXPENSES_LABEL} footnote="An estimate. Expenses dated this day count in full; one spread over several months counts only one day's share." currencyCode={data.currencyCode} />
        </>
      )}
      <TransactionDetailsDialog sale={selectedSale} open={!!selectedSale} onOpenChange={(open) => !open && setSelectedSale(null)} />
    </div>
  );
}
