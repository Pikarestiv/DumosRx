"use client";

import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface DayMetric {
  key: string;
  label: string;
  value: string;
  sub: string;
  tone?: "default" | "credit" | "good" | "bad";
  onOpen?: () => void;
}

const TONES = {
  default: "",
  credit: "text-amber-700 dark:text-amber-400",
  good: "text-emerald-700 dark:text-emerald-400",
  bad: "text-red-700 dark:text-red-400",
} as const;

export function DayMetricGrid({ metrics }: { metrics: DayMetric[] }) {
  return (
    <ul className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
      {metrics.map((metric) => {
        const body = (
          <>
            <span className="flex items-center justify-between text-[12.5px] text-muted-foreground">
              {metric.label}
              {metric.onOpen && <ChevronRight className="h-3.5 w-3.5" />}
            </span>
            <span className={cn("block text-xl font-semibold tabular-nums mt-0.5", TONES[metric.tone ?? "default"])}>
              {metric.value}
            </span>
            <span className="block text-[12px] text-muted-foreground mt-0.5">{metric.sub}</span>
          </>
        );
        const surface = "w-full h-full text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3";
        return (
          <li key={metric.key}>
            {metric.onOpen ? (
              <button type="button" onClick={metric.onOpen} aria-label={`${metric.label} ${metric.value}, ${metric.sub}`} className={cn(surface, "hover:border-primary/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>
                {body}
              </button>
            ) : (
              <div className={surface}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export interface BarItem {
  label: string;
  value: number;
}

export function DayBarCard({ title, items, format }: { title: string; items: BarItem[]; format: (value: number) => string }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  const shown = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <h3 className="text-[14px] font-semibold mb-3">{title}</h3>
      {shown.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">Nothing on this day.</p>
      ) : (
        <ul className="space-y-3">
          {shown.map((item) => (
            <li key={item.label}>
              <div className="flex justify-between gap-2 text-[13px] mb-1">
                <span className="truncate">{item.label}</span>
                <span className="font-semibold tabular-nums">{format(item.value)}</span>
              </div>
              <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                <div className="h-full bg-primary rounded-full" style={{ width: `${max > 0 ? (item.value / max) * 100 : 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
