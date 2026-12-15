import { cn } from "@/lib/utils";

export interface Kpi {
  label: string;
  value: string;
  sub?: string;
  tone?: "default" | "good" | "bad" | "warn";
}

const TONES = {
  default: "",
  good: "text-emerald-700 dark:text-emerald-400",
  bad: "text-red-700 dark:text-red-400",
  warn: "text-amber-700 dark:text-amber-400",
} as const;

export function KpiRow({ kpis }: { kpis: Kpi[] }) {
  return (
    <dl className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 lg:col-span-2">
      {kpis.map((kpi) => (
        <div key={kpi.label} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 shadow-sm">
          <dt className="text-[12.5px] text-muted-foreground">{kpi.label}</dt>
          <dd className={cn("text-xl font-semibold tabular-nums mt-0.5 truncate", TONES[kpi.tone ?? "default"])}>{kpi.value}</dd>
          {kpi.sub && <dd className="text-[12px] text-muted-foreground mt-0.5 truncate">{kpi.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function InsightCard({ title, sub, children, className }: { title: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm", className)}>
      <h3 className="text-[14.5px] font-semibold">{title}</h3>
      {sub && <p className="text-[12px] text-muted-foreground mb-3">{sub}</p>}
      {children}
    </section>
  );
}

export function isAllUncategorized(names: string[]): boolean {
  return names.length > 0 && names.every((name) => ["uncategorized", "general", ""].includes(name.trim().toLowerCase()));
}
