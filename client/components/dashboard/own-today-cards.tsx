"use client";

import Link from "next/link";
import { Banknote, ClipboardCheck, ReceiptText } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import type { DashboardToday } from "@/lib/hooks/use-dashboard-today";
import { cn, formatMetricCurrency } from "@/lib/utils";
import { DASHBOARD_CARD, TodayStatCard } from "./today-stat-card";

export const MY_DAY = "/my-day";

export function DailyCloseCard({ className }: { className?: string }) {
  return (
    <section
      aria-label="Daily close"
      className={cn(DASHBOARD_CARD, "flex-wrap items-center gap-4 border-primary/20 bg-primary/5 p-5 dark:bg-primary/10", className)}
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <ClipboardCheck aria-hidden="true" className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold text-foreground">Daily close</h2>
        <p className="text-sm text-muted-foreground">What should be in your drawer, and earlier days.</p>
      </div>
      <Link href={MY_DAY} className={cn(buttonVariants({ variant: "outline" }), "h-11 rounded-xl px-5 text-primary")}>
        View today
      </Link>
    </section>
  );
}

export function OwnTodayCards({ today, currency, showDailyClose }: { today: DashboardToday; currency?: string; showDailyClose: boolean }) {
  const money = (n: number) => formatMetricCurrency(n, currency);
  const loaded = today.isLoaded;
  const { count, refunds, gross } = today.sales;
  const cash = today.payments.cash;

  return (
    <section aria-label="Today" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <TodayStatCard
        label="Your sales today"
        icon={Banknote}
        tone="emerald"
        value={loaded ? money(gross) : null}
        amount={gross}
        href={MY_DAY}
        lines={
          <span>
            {count.toLocaleString()} {count === 1 ? "sale" : "sales"}
            {refunds > 0 && ` · ${money(refunds)} refunded`}
          </span>
        }
      />
      <TodayStatCard
        label="Cash taken"
        icon={ReceiptText}
        tone="blue"
        value={loaded ? money(cash) : null}
        amount={cash}
        href={MY_DAY}
        lines={<span>{today.cash.paidOut > 0 ? `${money(today.cash.paidOut)} paid out` : "Nothing paid out"}</span>}
      />
      {showDailyClose && <DailyCloseCard className="col-span-2 hidden lg:flex" />}
    </section>
  );
}
