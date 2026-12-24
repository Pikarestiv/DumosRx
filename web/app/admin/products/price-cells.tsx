import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatCatalogAmount, hasPositivePrice, pricedStoreTotal } from "@/lib/catalog-price";
import type { CatalogPriceStat } from "@/lib/types/admin-catalog";

const MUTED = "text-xs text-slate-500 dark:text-slate-400";

function MoreCurrencies({ price }: { price: CatalogPriceStat[] }) {
  const others = price.slice(1);
  const label = price.map((stat) => `${stat.currency}: ${formatCatalogAmount(stat.avg, stat.currency)}`).join(", ");
  return (
    <TooltipProvider delayDuration={1000}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label={label} className={`${MUTED} cursor-help underline decoration-dotted`}>
            +{others.length} more {others.length === 1 ? "currency" : "currencies"}
          </button>
        </TooltipTrigger>
        <TooltipContent>
          <ul>
            {price.map((stat) => (
              <li key={stat.currency}>
                {stat.currency}: {formatCatalogAmount(stat.avg, stat.currency)} average
              </li>
            ))}
          </ul>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

interface AvgPriceProps {
  price: CatalogPriceStat[];
  storeCount: number;
}

export function AvgPrice({ price, storeCount }: AvgPriceProps) {
  const first = price[0];
  if (!first) {
    return (
      <span aria-label="No prices yet" className="text-slate-400">
        -
      </span>
    );
  }
  const priced = pricedStoreTotal(price);
  return (
    <div className="space-y-0.5">
      <p className="font-semibold tabular-nums text-slate-900 dark:text-white">{formatCatalogAmount(first.avg, first.currency)}</p>
      {first.min !== first.max && (
        <p className={`${MUTED} tabular-nums`}>
          {formatCatalogAmount(first.min, first.currency)} - {formatCatalogAmount(first.max, first.currency)}
        </p>
      )}
      {price.length > 1 && <MoreCurrencies price={price} />}
      {priced !== storeCount && <p className={MUTED}>{priced} {priced === 1 ? "store" : "stores"} priced</p>}
    </div>
  );
}

export function StorePrice({ value, currency }: { value: string | null; currency: string | null }) {
  return hasPositivePrice(value) ? (
    <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{formatCatalogAmount(value, currency)}</span>
  ) : (
    <span className={MUTED}>No price</span>
  );
}
