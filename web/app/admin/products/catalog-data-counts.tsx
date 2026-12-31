import type { CatalogDataCounts } from "@/lib/types/admin-catalog";

const TILES: ReadonlyArray<{ key: keyof CatalogDataCounts; label: string }> = [
  { key: "families", label: "Families" },
  { key: "variants", label: "Variants" },
  { key: "observations", label: "Observed store products" },
  { key: "possible", label: "Possible matches" },
  { key: "conflict", label: "Conflicts" },
  { key: "unmatched", label: "Unmatched" },
];

export function CatalogDataCountsGrid({ counts }: { counts: CatalogDataCounts }) {
  return (
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
      {TILES.map(({ key, label }) => (
        <div key={key} className="rounded-2xl border border-slate-200 p-3 dark:border-slate-800">
          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</dt>
          <dd className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{counts[key].toLocaleString("en-US")}</dd>
        </div>
      ))}
    </dl>
  );
}
