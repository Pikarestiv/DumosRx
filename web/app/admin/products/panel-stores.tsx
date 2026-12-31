import type { CatalogStoreDifference } from "@/lib/types/admin-catalog";
import { Badge } from "@/components/ui/badge";
import { DifferenceNotes } from "./difference-notes";
import { StorePrice } from "./price-cells";

interface PanelStoresProps {
  storeCount: number;
  differences: CatalogStoreDifference[];
}

const identityLine = (row: CatalogStoreDifference) =>
  [row.name, row.strength, row.dosage_form, row.pack_size, row.barcode].filter(Boolean).join(" · ");

export function PanelStores({ storeCount, differences }: PanelStoresProps) {
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-slate-900 dark:text-white">
        Carried by {storeCount} {storeCount === 1 ? "store" : "stores"}
      </p>
      {differences.length > 0 && (
        <ul className="space-y-2" aria-label="Store differences">
          {differences.map((row) => (
            <li key={row.observation_id} className="rounded-2xl border border-slate-200 p-3 text-sm dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">
                  {row.store_name ?? "Unknown store"}
                </p>
                {row.is_demo && (
                  <Badge variant="outline" title="Demo store: excluded from the price statistics">
                    Demo
                  </Badge>
                )}
                <StorePrice value={row.selling_price} currency={row.currency} />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{identityLine(row)}</p>
              <DifferenceNotes differing={row.differing_fields} missing={row.missing_fields} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
