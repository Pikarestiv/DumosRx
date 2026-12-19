"use client";

import { cn } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { useStockVisibility } from "@/lib/hooks/use-stock-visibility";
import type { ScanLogEntry } from "@/lib/hooks/use-pos-scan-mode";
import { SCAN_MODE_CARD } from "./scan-mode-styles";

interface ScanModeLogProps {
  entries: ScanLogEntry[];
  onLink?: (code: string) => void;
}

type Tone = "success" | "warning" | "error" | "muted";

const TONE_CLASS: Record<Tone, string> = {
  success: "text-emerald-700 dark:text-emerald-400",
  warning: "text-amber-700 dark:text-amber-400",
  error: "text-destructive",
  muted: "text-muted-foreground",
};

function useDescribe() {
  const displayName = useDisplayName();
  const { canSeeQuantities } = useStockVisibility();
  return (outcome: ScanLogEntry["outcome"]): { label: string; result: string; tone: Tone } => {
    switch (outcome.kind) {
      case "added":
        return { label: displayName(outcome.product.name), result: `+${outcome.change.delta}`, tone: "success" };
      case "unknown":
        return { label: `${outcome.code} · not in your products`, result: "", tone: "error" };
      case "out_of_stock":
        return { label: displayName(outcome.product.name), result: "Out of stock", tone: "warning" };
      case "insufficient_stock":
        return {
          label: displayName(outcome.product.name),
          result: canSeeQuantities ? `Only ${outcome.available} left` : "Not enough stock",
          tone: "warning",
        };
      case "addon_only":
        return { label: displayName(outcome.product.name), result: "Add-on only", tone: "warning" };
      case "multiple_matches":
        return { label: outcome.code, result: `${outcome.matches.length} matches`, tone: "muted" };
      case "not_added":
        return { label: displayName(outcome.product.name), result: "Not added", tone: "muted" };
    }
  };
}

export function ScanModeLog({ entries, onLink }: ScanModeLogProps) {
  const describe = useDescribe();
  return (
    <section aria-label="Scan log" className={`${SCAN_MODE_CARD} p-5`}>
      <h3 className="text-sm font-semibold">Scan log</h3>
      {entries.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Scans appear here as you go.</p>
      ) : (
        <ol className="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
          {entries.map((entry) => {
            const { label, result, tone } = describe(entry.outcome);
            const isUnknown = entry.outcome.kind === "unknown";
            return (
              <li key={entry.id} className="flex items-center gap-4 py-2.5 text-sm">
                <time className="shrink-0 font-mono text-xs text-muted-foreground" dateTime={entry.at.toISOString()}>
                  {formatDateSafe(entry.at, "HH:mm:ss", "")}
                </time>
                <span className={cn("min-w-0 flex-1 truncate", isUnknown && TONE_CLASS.error)}>{label}</span>
                {isUnknown && onLink ? (
                  <button
                    type="button"
                    onClick={() => onLink(entry.outcome.kind === "unknown" ? entry.outcome.code : "")}
                    className="shrink-0 rounded font-semibold text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    Link
                  </button>
                ) : (
                  <span className={cn("shrink-0 font-semibold", TONE_CLASS[tone])}>{result}</span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
