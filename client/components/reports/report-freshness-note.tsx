import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ReportFreshness } from "@/lib/utils/report-run-description";

export function ReportFreshnessNote({ freshness }: { freshness: ReportFreshness | null }) {
  if (!freshness) return null;
  return (
    <div
      role="note"
      className={cn(
        "flex items-start gap-2 rounded-xl border px-3 py-2 text-[12.5px]",
        freshness.tone === "warning"
          ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-400"
          : "border-slate-200 dark:border-slate-800 text-muted-foreground",
      )}
    >
      <Clock className="h-3.5 w-3.5 mt-0.5 shrink-0" />
      <span>{freshness.text}</span>
    </div>
  );
}
