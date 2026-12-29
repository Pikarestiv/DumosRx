"use client";

import { lastSevenDays } from "@/lib/admin/sync-history";
import { cn } from "@/lib/utils";
import type { AdminStoreSyncHealth } from "@/lib/types/admin-platform";
import { SectionCard } from "./store-page-primitives";

const HEAD = "px-3 py-2 text-sm font-semibold text-slate-600 dark:text-slate-300";

export function StoreSyncLastSevenDays({ data, isError, now = new Date() }: { data?: AdminStoreSyncHealth; isError: boolean; now?: Date }) {
  if (isError) {
    return (
      <SectionCard title="Last 7 days">
        <p className="px-5 py-5 text-slate-600 sm:px-6 dark:text-slate-400">Sync history is unavailable for this store right now.</p>
      </SectionCard>
    );
  }

  const days = lastSevenDays(data?.daily ?? [], now);
  const most = Math.max(1, ...days.map((day) => day.accepted));

  return (
    <SectionCard title="Last 7 days">
      <table className="w-full">
        <caption className="sr-only">Changes accepted, refused and in conflict on each of the last 7 days</caption>
        <thead className="border-b border-slate-200 dark:border-slate-800">
          <tr>
            <th scope="col" className="w-20 pl-5 sm:pl-6"><span className="sr-only">Day</span></th>
            <th scope="col" className={cn(HEAD, "text-left")}>Accepted</th>
            <th scope="col" className={cn(HEAD, "text-right")}>Refused</th>
            <th scope="col" className={cn(HEAD, "pr-5 text-right sm:pr-6")}>Conflicts</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {days.map((day) => (
            <tr key={day.date}>
              <th scope="row" className="whitespace-nowrap py-2.5 pl-5 text-left font-normal text-slate-600 sm:pl-6 dark:text-slate-400">{day.label}</th>
              <td className="px-3 py-2.5">
                <div className="flex items-center gap-2">
                  {day.accepted > 0 && (
                    <span aria-hidden className="h-3 rounded-sm bg-primary" style={{ width: `${(day.accepted / most) * 70}%` }} />
                  )}
                  <span className="tabular-nums text-slate-900 dark:text-slate-100">{day.accepted.toLocaleString()}</span>
                </div>
              </td>
              <td className={cn("px-3 py-2.5 text-right tabular-nums", day.refused > 0 ? "font-semibold text-rose-700 dark:text-rose-400" : "text-slate-500 dark:text-slate-400")}>
                {day.refused.toLocaleString()}
              </td>
              <td className={cn("py-2.5 pr-5 text-right tabular-nums sm:pr-6", day.conflicted > 0 ? "font-semibold text-slate-900 dark:text-white" : "text-slate-500 dark:text-slate-400")}>
                {day.conflicted.toLocaleString()}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionCard>
  );
}
