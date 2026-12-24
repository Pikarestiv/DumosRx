import { AlertTriangle, Ban, Check, Clock, CloudOff, HelpCircle, Plus, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { storeChip } from "@/lib/admin/store-row-format";
import type { AdminStoreSummary } from "@/lib/types/admin";

interface ChipStyle {
  icon: LucideIcon;
  className: string;
}

const SLATE = "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300";

const CHIP_STYLES = new Map<string, ChipStyle>([
  ["sync_failing", { icon: AlertTriangle, className: "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-300" }],
  ["quiet", { icon: Clock, className: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300" }],
  ["selling", { icon: Check, className: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" }],
  ["offline", { icon: CloudOff, className: SLATE }],
  ["setting_up", { icon: Plus, className: "bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300" }],
  ["suspended", { icon: Ban, className: "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-300" }],
]);

const UNKNOWN: ChipStyle = { icon: HelpCircle, className: SLATE };

export function StoreStatusChip({ row, className }: { row: AdminStoreSummary; className?: string }) {
  const { key, label } = storeChip(row);
  const style = CHIP_STYLES.get(key) ?? UNKNOWN;
  const Icon = style.icon;
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-sm font-semibold", style.className, className)}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {label}
    </span>
  );
}
