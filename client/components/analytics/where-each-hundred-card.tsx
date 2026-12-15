import { InsightCard } from "./kpi-row";

interface WhereEachHundredCardProps {
  split: { costOfGoods: number; expenses: number; kept: number } | null;
  currencySymbol: string;
}

const SEGMENTS = [
  { key: "costOfGoods", label: "Cost of goods", className: "bg-sky-400 dark:bg-sky-500" },
  { key: "expenses", label: "Running costs (expenses)", className: "bg-amber-500" },
  { key: "kept", label: "Profit kept", className: "bg-primary" },
] as const;

export function WhereEachHundredCard({ split, currencySymbol }: WhereEachHundredCardProps) {
  return (
    <InsightCard title={`Where each ${currencySymbol}100 of sales went`} sub="Cost of the goods, running costs, and what you kept. Sales without a cost price are left out.">
      {!split ? (
        <p className="py-6 text-center text-[13px] text-muted-foreground">No sales with a cost price in this period.</p>
      ) : (
        <>
          <div className="flex h-4 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label="Share of each sale">
            {SEGMENTS.map((segment) => (
              <div key={segment.key} className={segment.className} style={{ width: `${Math.min(100, split[segment.key])}%` }} />
            ))}
          </div>
          <ul className="mt-4 space-y-2.5">
            {SEGMENTS.map((segment) => (
              <li key={segment.key} className="flex items-center justify-between text-[13px]">
                <span className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${segment.className}`} />
                  {segment.label}
                </span>
                <span className="font-semibold tabular-nums">
                  {currencySymbol}
                  {split[segment.key].toFixed(1)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </InsightCard>
  );
}
