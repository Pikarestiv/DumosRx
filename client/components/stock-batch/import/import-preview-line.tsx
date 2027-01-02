"use client";

import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { PlanLine } from "@/lib/product-import/types";

interface ImportPreviewLineProps {
  line: PlanLine;
  onToggleLine: (lineKey: string) => void;
  onToggleRow: (sheetRow: number) => void;
  onFieldChoice: (lineKey: string, field: string, value: unknown) => void;
  onToggleSuggestion: (lineKey: string) => void;
}

const ACTION_BADGE: Record<PlanLine["action"], { label: string; className: string }> = {
  create: { label: "Create", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800" },
  update: { label: "Update", className: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200 border-sky-200 dark:border-sky-800" },
  no_change: { label: "No change", className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700" },
  conflict: { label: "Conflict", className: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200 border-red-200 dark:border-red-800" },
};

function parseConflictValue(field: string, raw: string): unknown {
  if (field === "selling_price" || field === "reorder_level" || field === "max_stock_level" || field === "cost_price") {
    return Number(raw);
  }
  if (field === "show_online") {
    return raw === "true";
  }
  return raw;
}

function formatConflictOption(field: string, value: unknown): string {
  if (field === "show_online") return value ? "Yes" : "No";
  return String(value);
}

export function ImportPreviewLineControls({
  line,
  onFieldChoice,
  onToggleSuggestion,
}: Pick<ImportPreviewLineProps, "line" | "onFieldChoice" | "onToggleSuggestion">) {
  const name = String(line.fields.name ?? "");
  const priceConflict = line.conflicts.find((c) => c.field === "selling_price");
  const otherConflicts = line.conflicts.filter((c) => c.field !== "selling_price");

  return (
    <div className="flex flex-col gap-1.5 text-xs">
      {line.matchedName && line.matchedName.toLowerCase() !== name.toLowerCase() && (
        <span className="text-muted-foreground">Matches catalog: {line.matchedName}</span>
      )}
      {line.changes.length > 0 && (
        <div className="flex flex-wrap gap-2 text-muted-foreground">
          {line.changes.map((c) => (
            <span key={c.field}>
              {c.field}: {String(c.from ?? "—")} → {String(c.to ?? "—")}
            </span>
          ))}
        </div>
      )}
      {line.recountTarget !== null && (
        <span className="text-sky-700 dark:text-sky-300">
          Stock {line.currentStock ?? 0} → {line.recountTarget} (recount)
        </span>
      )}
      {priceConflict && (
        <div className="flex items-center gap-2">
          <span className="text-amber-700 dark:text-amber-300">Selling price:</span>
          <Select
            value={String(priceConflict.chosen ?? "")}
            onValueChange={(v) => onFieldChoice(line.key, "selling_price", Number(v))}
          >
            <SelectTrigger aria-label={`Choose selling price for ${name}`} className="h-7 w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {priceConflict.values.map((v) => (
                <SelectItem key={String(v)} value={String(v)}>
                  {String(v)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {otherConflicts.map((c) => (
        <div key={c.choiceKey ?? c.field} className="flex items-center gap-2">
          <span className="text-amber-700 dark:text-amber-300">{c.field}:</span>
          <Select
            value={String(c.chosen ?? "")}
            onValueChange={(v) => onFieldChoice(line.key, c.choiceKey ?? c.field, parseConflictValue(c.field, v))}
          >
            <SelectTrigger aria-label={`Choose ${c.field} for ${name}`} className="h-7 w-36 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {c.values.map((v) => (
                <SelectItem key={String(v)} value={String(v)}>
                  {formatConflictOption(c.field, v)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ))}
      {line.blocking && <span className="text-red-700 dark:text-red-300 font-medium">{line.blocking}</span>}
      {line.notices.length > 0 && (
        <span className="text-amber-700 dark:text-amber-300">{line.notices.join(" · ")}</span>
      )}
      {line.suggestion && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => onToggleSuggestion(line.key)}
          >
            Use existing ({line.suggestion.name})
          </Button>
        </div>
      )}
      {line.suggestionSourceKey && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => onToggleSuggestion(line.suggestionSourceKey!)}
          >
            Create as new instead
          </Button>
        </div>
      )}
    </div>
  );
}

export function ActionBadge({ action }: { action: PlanLine["action"] }) {
  const cfg = ACTION_BADGE[action];
  return (
    <Badge variant="outline" className={cfg.className}>
      {cfg.label}
    </Badge>
  );
}

export function NestedBatchList({
  line,
  onToggleRow,
}: Pick<ImportPreviewLineProps, "line" | "onToggleRow">) {
  if (line.batches.length === 0) return null;
  const name = String(line.fields.name ?? "");
  return (
    <div className="mt-2 pl-6 flex flex-col gap-1.5 border-l border-slate-200 dark:border-slate-700">
      {line.batches.map((batch) => (
        <div
          key={`${line.key}-${batch.batchNumber}`}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"
        >
          <span className="sr-only">Batch of {name}:</span>
          {batch.sheetRows.map((sheetRow) => (
            <label key={sheetRow} className="inline-flex items-center gap-1 cursor-pointer">
              <Checkbox
                aria-label={`Include row ${sheetRow} of ${name} (${batch.batchNumber})`}
                checked
                onCheckedChange={() => onToggleRow(sheetRow)}
              />
              <span>Row {sheetRow}</span>
            </label>
          ))}
          <span className="font-medium text-foreground">{batch.batchNumber}</span>
          <span>Qty {batch.quantity}</span>
          <span>{formatDateSafe(batch.expiryDate, "dd/MM/yyyy", "No expiry")}</span>
          {batch.costPrice !== null && <span>Cost {batch.costPrice}</span>}
          {batch.supplier && <span>{batch.supplier}</span>}
        </div>
      ))}
    </div>
  );
}
