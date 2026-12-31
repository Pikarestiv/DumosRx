import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { CatalogSource } from "@/lib/types/admin-catalog";

const SOURCE_STYLES = new Map<CatalogSource, { label: string; className: string }>([
  ["NAFDAC", { label: "NAFDAC", className: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" }],
  ["Store", { label: "Store scan", className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" }],
  ["Suggestions", { label: "Suggestions file", className: "bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-300" }],
  ["You", { label: "You", className: "bg-slate-900 text-white dark:bg-white dark:text-slate-900" }],
]);

interface ProvenanceChipProps {
  source: CatalogSource | null;
  conflicting?: boolean;
  className?: string;
  prefix?: string;
}

export function ProvenanceChip({ source, conflicting = false, className, prefix = "" }: ProvenanceChipProps) {
  if (conflicting) {
    return (
      <Badge variant="outline" className={cn("border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300", className)}>
        Conflicting
      </Badge>
    );
  }
  const style = source ? SOURCE_STYLES.get(source) : undefined;
  if (!style) return null;
  return (
    <Badge variant="outline" className={cn("border-transparent font-semibold", style.className, className)}>
      {prefix}{style.label}
    </Badge>
  );
}
