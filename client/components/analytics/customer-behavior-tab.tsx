"use client";

import Link from "next/link";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { CustomerSalesSummary } from "@/lib/db/queries/analytics-insights";
import { formatReportMoney } from "@/lib/utils/report-cell-format";
import { InsightCard, KpiRow } from "./kpi-row";

const WALK_IN_MAJORITY = 0.5;

interface CustomerBehaviorTabProps {
  summary: CustomerSalesSummary | undefined;
  currencyCode?: string;
}

export function customerKpis(summary: CustomerSalesSummary, money: (n: number) => string) {
  const share = summary.transactions > 0 ? Math.round((summary.namedTransactions / summary.transactions) * 100) : 0;
  const walkIns = summary.transactions - summary.namedTransactions;
  return [
    { label: "Customers who bought", value: String(summary.customersWhoBought), sub: "named at checkout" },
    { label: "Sales to named customers", value: `${summary.namedTransactions} of ${summary.transactions}`, sub: `${share}% of sales` },
    { label: "Walk-in sales", value: money(summary.walkInTotal), sub: `${walkIns} sale${walkIns === 1 ? "" : "s"} with no customer` },
    { label: "Owed by these customers", value: money(summary.topCustomers.reduce((sum, c) => sum + c.owes, 0)), sub: "on credit, still unpaid", tone: "warn" as const },
  ];
}

export function CustomerBehaviorTab({ summary, currencyCode }: CustomerBehaviorTabProps) {
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const money = (n: number) => formatReportMoney(n, currencyCode);
  if (!summary || summary.transactions === 0) {
    return <p className="py-12 text-center text-[13px] text-muted-foreground">No sales in this period. Try a longer period.</p>;
  }
  const mostlyWalkIns = summary.namedTransactions / summary.transactions < WALK_IN_MAJORITY;
  const repeaters = summary.topCustomers.filter((c) => c.sales > 1).length;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <KpiRow kpis={customerKpis(summary, money)} />
      <InsightCard title="Repeat buying" className="lg:col-span-2">
        <p className="text-[13px] text-muted-foreground">
          {mostlyWalkIns
            ? "Most sales are walk-ins, so loyalty and repeat buying can't be measured yet. Adding the customer at checkout (even just a phone number) fills this in."
            : `${repeaters} of ${summary.customersWhoBought} named customers bought more than once in this period.`}
        </p>
      </InsightCard>
      <InsightCard title="Top customers" sub="Who bought the most in this period." className="lg:col-span-2">
        {summary.topCustomers.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted-foreground">No sale in this period had a customer on it.</p>
        ) : isDesktop ? (
          <div role="table" aria-label="Top customers" className="text-[13px]">
            <div role="row" className="grid grid-cols-[2fr_1fr_1fr_1fr] gap-3 border-b border-slate-200 dark:border-slate-800 pb-2 text-[11px] font-semibold uppercase text-muted-foreground">
              <span role="columnheader">Customer</span>
              <span role="columnheader" className="text-right">Sales</span>
              <span role="columnheader" className="text-right">Spent</span>
              <span role="columnheader" className="text-right">Still owes</span>
            </div>
            {summary.topCustomers.map((c) => (
              <div role="row" key={c.name} className="grid grid-cols-[2fr_1fr_1fr_1fr] gap-3 py-2 border-b border-slate-100 dark:border-slate-800/60">
                <span role="cell" className="truncate">{c.name}</span>
                <span role="cell" className="text-right tabular-nums">{c.sales}</span>
                <span role="cell" className="text-right tabular-nums font-semibold">{money(c.spent)}</span>
                <span role="cell" className="text-right tabular-nums">{c.owes > 0 ? money(c.owes) : "—"}</span>
              </div>
            ))}
          </div>
        ) : (
          <ul className="space-y-2">
            {summary.topCustomers.map((c) => (
              <li key={c.name} data-top-customer-card-mobile className="flex justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-[13px]">
                <span>
                  <span className="block font-medium">{c.name}</span>
                  <span className="text-[12px] text-muted-foreground">{c.sales} sale{c.sales === 1 ? "" : "s"} · spent {money(c.spent)}</span>
                </span>
                <span className="text-right text-[12.5px]">{c.owes > 0 ? `Owes ${money(c.owes)}` : "Paid up"}</span>
              </li>
            ))}
          </ul>
        )}
        <Link href="/reports?tab=reports&report=customers" className="mt-3 inline-block text-[12.5px] font-medium text-primary hover:underline">
          Loyalty & balances report
        </Link>
      </InsightCard>
    </div>
  );
}
