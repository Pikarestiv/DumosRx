"use client";

import type { StaffSummary } from "@/lib/db/queries/analytics-insights";
import { formatReportMoney } from "@/lib/utils/report-cell-format";
import { InsightCard, KpiRow } from "./kpi-row";

interface StaffPerformanceTabProps {
  staff: StaffSummary[];
  currencyCode?: string;
}

const COLUMNS = "grid grid-cols-[1.6fr_repeat(6,minmax(0,1fr))] gap-3";

export function StaffPerformanceTab({ staff, currencyCode }: StaffPerformanceTabProps) {
  const money = (n: number) => formatReportMoney(n, currencyCode);
  const sellers = staff.filter((s) => s.sales > 0);
  if (staff.length === 0) {
    return <p className="py-12 text-center text-[13px] text-muted-foreground">Nobody sold, refunded or paid out anything in this period.</p>;
  }
  const top = sellers[0];
  const sum = (key: "refunds" | "discounts" | "paidOut") => staff.reduce((total, s) => total + s[key], 0);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <KpiRow
        kpis={[
          { label: "Staff who sold", value: String(sellers.length), sub: "in this period" },
          { label: "Top seller", value: top ? top.name : "—", sub: top ? money(top.total) : undefined },
          { label: "Refunds given", value: money(sum("refunds")), sub: "by the staff who processed them" },
          { label: "Paid out from tills", value: money(sum("paidOut")), sub: "cash expenses each person logged" },
        ]}
      />
      <InsightCard
        title="Staff performance"
        sub="Refunds, discounts and paid-outs help spot problems early. Voids aren't shown: the till never voids a sale, so there are none to count."
        className="lg:col-span-2"
      >
        <div className="overflow-x-auto">
          <div role="table" aria-label="Staff performance" className="min-w-[640px] text-[13px]">
            <div role="row" className={`${COLUMNS} border-b border-slate-200 dark:border-slate-800 pb-2 text-[11px] font-semibold uppercase text-muted-foreground whitespace-nowrap`}>
              <span role="columnheader">Staff</span>
              <span role="columnheader" className="text-right">Sales</span>
              <span role="columnheader" className="text-right">Total</span>
              <span role="columnheader" className="text-right">Average</span>
              <span role="columnheader" className="text-right">Refunds</span>
              <span role="columnheader" className="text-right">Discounts</span>
              <span role="columnheader" className="text-right">Paid out</span>
            </div>
            {staff.map((s) => (
              <div role="row" key={s.id} className={`${COLUMNS} py-2 border-b border-slate-100 dark:border-slate-800/60 tabular-nums`}>
                <span role="cell" className="truncate font-medium">{s.name || "Unnamed staff"}</span>
                <span role="cell" className="text-right">{s.sales}</span>
                <span role="cell" className="text-right font-semibold">{money(s.total)}</span>
                <span role="cell" className="text-right">{s.sales > 0 ? money(s.total / s.sales) : "—"}</span>
                <span role="cell" className="text-right">{s.refunds ? money(s.refunds) : "—"}</span>
                <span role="cell" className="text-right">{s.discounts ? money(s.discounts) : "—"}</span>
                <span role="cell" className="text-right">{s.paidOut ? money(s.paidOut) : "—"}</span>
              </div>
            ))}
          </div>
        </div>
      </InsightCard>
    </div>
  );
}
