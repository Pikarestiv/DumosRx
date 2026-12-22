"use client";

import { Checkbox } from "@/components/ui/checkbox";
import type { PlanLine } from "@/lib/product-import/types";
import {
  ActionBadge,
  ImportPreviewLineControls,
  NestedBatchList,
} from "./import-preview-line";

interface ImportPreviewListProps {
  lines: PlanLine[];
  onToggleLine: (lineKey: string) => void;
  onToggleRow: (sheetRow: number) => void;
  onFieldChoice: (lineKey: string, field: string, value: unknown) => void;
  onToggleSuggestion: (lineKey: string) => void;
}

export function ImportPreviewTable({
  lines,
  onToggleLine,
  onToggleRow,
  onFieldChoice,
  onToggleSuggestion,
}: ImportPreviewListProps) {
  return (
    <div className="hidden md:block overflow-x-auto bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-muted-foreground">
            <th className="p-3 w-10">Include</th>
            <th className="p-3">Status</th>
            <th className="p-3">Product</th>
            <th className="p-3">Category / Size</th>
            <th className="p-3">Price</th>
            <th className="p-3">Details &amp; Batches</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const name = String(line.fields.name ?? "");
            return (
              <tr
                key={line.key}
                className="border-b border-slate-100 dark:border-slate-800/60 align-top"
              >
                <td className="p-3">
                  <Checkbox
                    aria-label={`Include ${name}`}
                    checked={line.included}
                    onCheckedChange={() => onToggleLine(line.key)}
                  />
                </td>
                <td className="p-3 whitespace-nowrap">
                  <ActionBadge action={line.action} />
                </td>
                <td className="p-3 font-medium">
                  <div>{name}</div>
                  <div className="text-xs font-normal text-muted-foreground">
                    Row {line.sheetRows.join(", ")}
                  </div>
                </td>
                <td className="p-3 text-xs text-muted-foreground">
                  <div>{String(line.fields.category ?? "—")}</div>
                  {line.fields.strength ? <div>{String(line.fields.strength)}</div> : null}
                </td>
                <td className="p-3 whitespace-nowrap">
                  {String(line.fields.selling_price ?? 0)}
                </td>
                <td className="p-3">
                  <ImportPreviewLineControls
                    line={line}
                    onFieldChoice={onFieldChoice}
                    onToggleSuggestion={onToggleSuggestion}
                  />
                  <NestedBatchList line={line} onToggleRow={onToggleRow} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
