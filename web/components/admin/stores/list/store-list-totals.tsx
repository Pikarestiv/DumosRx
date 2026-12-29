import { formatStoreMoney } from "@/lib/admin/store-row-format";
import type { AdminStoreListTotals } from "@/lib/types/admin";

export function CurrencyLines({ totals, className }: { totals: Record<string, number>; className?: string }) {
  const entries = Object.entries(totals ?? {});
  if (entries.length === 0) return <span className="text-slate-500 dark:text-slate-400">None yet</span>;
  return (
    <span className={className}>
      {entries.map(([currency, amount]) => (
        <span key={currency} className="block font-semibold tabular-nums text-slate-900 dark:text-white">
          {formatStoreMoney(amount, currency)}
        </span>
      ))}
    </span>
  );
}

export const totalsLabel = (totals: AdminStoreListTotals) =>
  `Total for ${totals.store_count.toLocaleString()} ${totals.store_count === 1 ? "store" : "stores"}`;

export function StoreListPhoneTotals({ totals }: { totals: AdminStoreListTotals }) {
  return (
    <section aria-label={totalsLabel(totals)} className="grid grid-cols-2 gap-4">
      <div>
        <p className="text-sm text-slate-500 dark:text-slate-400">Sales, 30 days</p>
        <CurrencyLines totals={totals.sales_30d_by_currency} />
      </div>
      <div>
        <p className="text-sm text-slate-500 dark:text-slate-400">Stock at cost</p>
        <CurrencyLines totals={totals.stock_at_cost_by_currency} />
      </div>
    </section>
  );
}
