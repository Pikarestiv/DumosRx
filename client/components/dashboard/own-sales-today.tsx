"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/context/auth-context";
import { useStore } from "@/lib/context/store-context";
import { getDailyCloseData } from "@/lib/db/queries/sales";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { queryKeys } from "@/lib/query-keys";
import { cn, formatMetricCurrency, getLocalTodayDate } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { DASHBOARD_CARD } from "./today-stat-card";
import { MY_DAY } from "./own-today-cards";

const PHONE_ROWS = 4;
const MAX_ROWS = 50;

const METHOD_LABELS = new Map([
  ["cash", "Cash"],
  ["card", "Card"],
  ["transfer", "Transfer"],
  ["mobile", "Transfer"],
  ["credit", "On credit"],
  ["mixed", "Split payment"],
]);

export function OwnSalesToday({ className }: { className?: string }) {
  const { user } = useAuth();
  const { storeProfile, storeType } = useStore();
  const displayName = useDisplayName();
  const today = getLocalTodayDate();
  const { data } = useQuery({
    ...queryKeys.dailyClose.data(today, user?.id, false),
    queryFn: () => getDailyCloseData(today, storeType, user?.id, { withItems: false }),
    enabled: !!user?.id,
  });
  const sales = useMemo(
    () => [...(data?.salesToday ?? [])].sort((a, b) => String(b.transaction_date).localeCompare(String(a.transaction_date))),
    [data],
  );

  return (
    <section aria-label="Your sales today" className={cn(DASHBOARD_CARD, "overflow-hidden", className)}>
      <div className="flex items-center justify-between gap-3 px-5 py-4">
        <h2 className="text-base font-semibold text-foreground">Your sales today</h2>
        {sales.length > PHONE_ROWS && (
          <Link href={MY_DAY} className="flex min-h-11 items-center text-sm font-semibold text-primary lg:hidden">
            See all {sales.length}
          </Link>
        )}
      </div>
      {sales.length === 0 ? (
        <p className="border-t border-slate-200 px-5 py-4 text-sm text-muted-foreground dark:border-slate-800">
          {data ? "No sales yet today. They show here as you ring them up." : "Loading your sales…"}
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {sales.slice(0, MAX_ROWS).map((sale, index) => (
            <li key={sale.id} className={cn("items-center justify-between gap-3 px-5 py-3", index >= PHONE_ROWS ? "hidden lg:flex" : "flex")}>
              <span className="min-w-0">
                <span className="block truncate text-[15px] text-foreground">
                  {sale.item_names ? displayName(sale.item_names.replace(/\|\|/g, ", ")) : "Sale"}
                </span>
                <span className="text-[13px] text-muted-foreground">
                  {formatDateSafe(sale.transaction_date, "HH:mm", "")} · {METHOD_LABELS.get(String(sale.payment_method).toLowerCase()) ?? "Other"}
                </span>
              </span>
              <span className="shrink-0 text-[15px] font-semibold tabular-nums text-foreground">
                {formatMetricCurrency(sale.total_amount, storeProfile?.currency)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
