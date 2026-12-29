import { formatCatalogAmount } from "@/lib/catalog-price";
import type { CatalogPriceStat } from "@/lib/types/admin-catalog";

const Figure = ({ label, value }: { label: string; value: string }) => (
  <div>
    <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
    <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">{value}</dd>
  </div>
);

export function PanelPrices({ price }: { price: CatalogPriceStat[] }) {
  return (
    <section aria-label="Prices" className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h3 className="font-serif text-lg font-bold text-slate-900 dark:text-white">Prices</h3>
      {price.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">No prices yet</p>
      ) : (
        price.map((stat) => (
          <div key={stat.currency} role="group" aria-label={stat.currency} className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-widest text-slate-500">{stat.currency}</p>
            <dl className="grid grid-cols-4 gap-2 text-sm">
              <Figure label="Lowest" value={formatCatalogAmount(stat.min, stat.currency)} />
              <Figure label="Average" value={formatCatalogAmount(stat.avg, stat.currency)} />
              <Figure label="Highest" value={formatCatalogAmount(stat.max, stat.currency)} />
              <Figure label="Priced by" value={`${stat.stores} ${stat.stores === 1 ? "store" : "stores"}`} />
            </dl>
          </div>
        ))
      )}
      <p className="text-xs text-slate-500 dark:text-slate-400">Selling price per base unit as each store sells it. Unpriced items are excluded.</p>
    </section>
  );
}
