import { cn } from "@/lib/utils";
import type { CatalogMissing, CatalogMissingCounts } from "@/lib/types/admin-catalog";

const CARDS: ReadonlyArray<{ key: CatalogMissing; label: string }> = [
  { key: "category", label: "Missing category" },
  { key: "barcode", label: "Missing barcode" },
  { key: "nafdac", label: "Missing NAFDAC number" },
  { key: "details", label: "Missing details" },
];

interface MissingCardsProps {
  counts: CatalogMissingCounts | undefined;
  active: CatalogMissing | "";
  onSelect: (next: CatalogMissing | "") => void;
}

export function MissingCards({ counts, active, onSelect }: MissingCardsProps) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {CARDS.map(({ key, label }) => {
        const selected = active === key;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={selected}
            aria-label={`${label}, ${counts?.[key] ?? 0}`}
            onClick={() => onSelect(selected ? "" : key)}
            className={cn(
              "rounded-3xl border bg-white p-4 text-left shadow-sm transition-colors dark:bg-slate-900",
              selected
                ? "border-emerald-500 ring-2 ring-emerald-500/30"
                : "border-slate-200 hover:border-emerald-300 dark:border-slate-800",
            )}
          >
            <span className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">{label}</span>
            <span className="mt-1 block text-3xl font-black text-slate-900 dark:text-white">
              {counts ? counts[key].toLocaleString() : "-"}
            </span>
          </button>
        );
      })}
    </div>
  );
}
