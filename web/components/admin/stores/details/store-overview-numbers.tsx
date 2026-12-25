import { formatStoreMoney } from "@/lib/admin/store-row-format";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";

interface Tile {
  label: string;
  value: string;
  detail: string | null;
}

const plural = (n: number, noun: string) => `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;
const joined = (...parts: Array<string | null | false | undefined>) => parts.filter(Boolean).join(", ") || null;

function storeClock(at: string, zone: string): string {
  try {
    const time = new Date(at);
    if (Number.isNaN(time.getTime())) return "";
    return new Intl.DateTimeFormat("en-GB", { timeZone: zone || undefined, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(time);
  } catch {
    return formatDateSafe(at, "HH:mm", "");
  }
}

function tiles(store: AdminStoreDetail): Tile[] {
  const overview = store.overview;
  const products = store.operational_metrics?.inventory?.products ?? store.counts.products;

  if (!overview) {
    return [
      { label: "All sales so far", value: store.business_metrics?.revenue ?? store.counts.sales.toLocaleString(), detail: store.business_metrics?.revenue ? plural(store.counts.sales, "sale") : null },
      { label: "Products", value: store.counts.products.toLocaleString(), detail: null },
    ];
  }

  const money = (amount: number | null | undefined) => (amount == null ? null : formatStoreMoney(amount, store.currency));
  const clock = overview.as_of ? storeClock(overview.as_of, overview.timezone) : "";
  const asOf = clock ? `as of ${clock}` : null;
  const since = formatDateSafe(overview.all_time.first_sale_at, "dd/MM/yyyy", "");
  const last30Amount = money(overview.last_30.amount);
  const allAmount = money(overview.all_time.amount);
  const average = money(overview.last_30.average);

  return [
    { label: "Sales today", value: overview.today.count.toLocaleString(), detail: joined(money(overview.today.amount), asOf) },
    last30Amount
      ? { label: "Last 30 days", value: last30Amount, detail: joined(plural(overview.last_30.count, "sale"), average && `${average} each`) }
      : { label: "Last 30 days", value: overview.last_30.count.toLocaleString(), detail: "sales" },
    overview.stock_at_cost == null
      ? { label: "Products", value: products.toLocaleString(), detail: null }
      : { label: "Stock at cost", value: formatStoreMoney(overview.stock_at_cost, store.currency), detail: plural(products, "product") },
    allAmount
      ? { label: "All sales so far", value: allAmount, detail: `${plural(overview.all_time.count, "sale")}${since ? ` since ${since}` : ""}` }
      : { label: "All sales so far", value: overview.all_time.count.toLocaleString(), detail: since ? `sales since ${since}` : "sales" },
  ];
}

export function StoreOverviewNumbers({ store }: { store: AdminStoreDetail }) {
  return (
    <dl aria-label="Store numbers" className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl border border-slate-200 bg-slate-200 shadow-sm lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-800">
      {tiles(store).map((tile) => (
        <div key={tile.label} className="min-w-0 bg-white p-5 sm:p-6 dark:bg-slate-900">
          <dt className="text-sm text-slate-600 dark:text-slate-400">{tile.label}</dt>
          <dd className="mt-1 break-words text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-white">{tile.value}</dd>
          {tile.detail && <dd className="mt-1 text-sm text-slate-500 dark:text-slate-400">{tile.detail}</dd>}
        </div>
      ))}
    </dl>
  );
}
