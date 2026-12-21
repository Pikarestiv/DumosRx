"use client";

import { Checkbox } from "@/components/ui/checkbox";
import type { PlanLine } from "@/lib/product-import/types";
import {
  ActionBadge,
  ImportPreviewLineControls,
  NestedBatchList,
} from "./import-preview-line";

interface ImportPreviewCardsProps {
  lines: PlanLine[];
  onToggleLine: (lineKey: string) => void;
  onToggleRow: (sheetRow: number) => void;
  onFieldChoice: (lineKey: string, field: string, value: unknown) => void;
  onToggleSuggestion: (lineKey: string) => void;
}

export function ImportPreviewCards({
  lines,
  onToggleLine,
  onToggleRow,
  onFieldChoice,
  onToggleSuggestion,
}: ImportPreviewCardsProps) {
  return (
    <div className="md:hidden flex flex-col gap-3">
      {lines.map((line) => {
        const name = String(line.fields.name ?? "");
        return (
          <div
            key={line.key}
            className="p-3 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col gap-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Checkbox
                  aria-label={`Include ${name}`}
                  checked={line.included}
                  onCheckedChange={() => onToggleLine(line.key)}
                />
                <div className="min-w-0">
                  <div className="font-medium text-sm truncate">{name}</div>
                  <div className="text-xs text-muted-foreground">
                    Row {line.sheetRows.join(", ")} · Price {String(line.fields.selling_price ?? 0)}
                  </div>
                </div>
              </div>
              <ActionBadge action={line.action} />
            </div>
            <ImportPreviewLineControls
              line={line}
              onFieldChoice={onFieldChoice}
              onToggleSuggestion={onToggleSuggestion}
            />
            <NestedBatchList line={line} onToggleRow={onToggleRow} />
          </div>
        );
      })}
    </div>
  );
}
