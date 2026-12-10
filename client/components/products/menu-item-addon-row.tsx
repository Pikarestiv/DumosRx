import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency, getCurrencySymbol } from "@/lib/utils";
import type { EditableAddonRow } from "./add-product-form-state";
import { CurrencyInput } from "./currency-input";

interface Props {
  row: EditableAddonRow;
  currency?: string;
  isFirst: boolean;
  isLast: boolean;
  onPriceChange: (rawValue: string) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}

export const ADDON_TABLE_GRID = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_10.5rem_auto]";

export function MenuItemAddonRow({ row, currency, isFirst, isLast, onPriceChange, onMove, onRemove }: Props) {
  const label = `${row.name}${row.strength ? ` (${row.strength})` : ""}`;
  return (
    <div className={`${ADDON_TABLE_GRID} items-center border-t border-slate-200 px-3 py-2.5 sm:px-4 dark:border-slate-800`}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate font-medium capitalize">{label}</span>
        <span className="text-sm text-muted-foreground">Default {formatCurrency(row.default_price, currency)}</span>
      </div>
      <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">
        <CurrencyInput
          symbol={getCurrencySymbol(currency)}
          aria-label={`Price of ${row.name} on this dish`}
          placeholder={row.default_price.toLocaleString("en-NG")}
          value={row.price_override ?? ""}
          onChange={(e) => onPriceChange(e.target.value)}
        />
      </div>
      <div className="col-start-2 row-start-1 flex items-center sm:col-start-auto sm:row-start-auto">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={`Move ${row.name} up`}
          disabled={isFirst}
          onClick={() => onMove(-1)}
        >
          <ArrowUp className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={`Move ${row.name} down`}
          disabled={isLast}
          onClick={() => onMove(1)}
        >
          <ArrowDown className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-9 text-muted-foreground"
          aria-label={`Remove ${row.name}`}
          onClick={onRemove}
        >
          <X className="size-4" />
        </Button>
      </div>
    </div>
  );
}
