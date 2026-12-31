"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import { bucketLabel, growthSentence } from "@/lib/admin/store-overview-format";
import type { AdminStoreOverview } from "@/lib/types/admin-store-detail";
import { CARD_SURFACE } from "./store-page-primitives";

type Range = "days" | "months";

interface BarShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: { current?: boolean };
}

const BAR_FILL = "var(--color-indigo-600)";

function SalesBar({ x = 0, y = 0, width = 0, height = 0, payload }: BarShapeProps) {
  if (!payload?.current) return <rect x={x} y={y} width={width} height={height} rx={3} fill={BAR_FILL} />;
  const tall = Math.max(height, 4);
  return <rect x={x} y={y + height - tall} width={width} height={tall} rx={3} fill="var(--color-indigo-100)" fillOpacity={0.5} stroke={BAR_FILL} strokeDasharray="3 3" />;
}

export function StoreSalesChart({ overview }: { overview: AdminStoreOverview }) {
  const [range, setRange] = useState<Range>("days");
  const monthly = range === "months";
  const buckets = monthly
    ? overview.monthly.map((entry) => ({ key: entry.month, count: entry.count }))
    : overview.daily.map((entry) => ({ key: entry.date, count: entry.count }));
  const last = buckets.length - 1;
  const data = buckets.map((bucket, index) => ({
    ...bucket,
    current: index === last,
    label: index === last ? (monthly ? "This month" : "Today") : bucketLabel(bucket.key, monthly),
  }));
  const growth = growthSentence(overview.count_change_pct);
  const title = monthly ? "Sales a month" : "Sales a day";

  return (
    <section aria-labelledby="store-sales-chart" className={cn(CARD_SURFACE, "p-5 sm:p-6")}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="store-sales-chart" className="font-serif text-xl font-bold text-slate-900 dark:text-white">
          {title}
        </h2>
        <div role="group" aria-label="Chart range" className="flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {(["days", "months"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={range === option}
              onClick={() => setRange(option)}
              className={cn(
                "min-h-11 rounded-lg px-3 text-sm font-medium text-slate-600 dark:text-slate-300",
                range === option && "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white",
              )}
            >
              {option === "days" ? "30 days" : "6 months"}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4 h-56 w-full" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} className="stroke-slate-200 dark:stroke-slate-800" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} />
            <Bar dataKey="count" isAnimationActive={false} shape={SalesBar} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      {growth && !monthly && <p className="mt-4 font-semibold text-slate-900 dark:text-white">{growth}</p>}
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">{monthly ? "Month" : "Day"}</th>
            <th scope="col">Sales</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((bucket, index) => (
            <tr key={bucket.key}>
              <th scope="row">{index === last ? `${bucketLabel(bucket.key, monthly, true)} (so far)` : bucketLabel(bucket.key, monthly, true)}</th>
              <td>{bucket.count.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
