import { formatMoney } from "@/lib/utils/currency";
import type { AdminStoreListTotals } from "@/lib/types/admin";

export function CurrencyLines({ totals, className }: { totals: Record<string, number>; className?: string }) {
  const entries = Object.entries(totals ?? {});
  if (entries.length === 0) return <span className="text-slate-500 dark:text-slate-400">None yet</span>;
  return (
    <span className={className}>
      {entries.map(([currency, amount]) => (
        <span key={currency} className="block font-semibold tabular-nums text-slate-900 dark:text-white">
          {formatMoney(amount, currency)}
        </span>
      ))}
    </span>
  );
}

export const totalsLabel = (totals: AdminStoreListTotals) =>
  `Total for ${totals.store_count.toLocaleString()} ${totals.store_count === 1 ? "store" : "stores"}`;
