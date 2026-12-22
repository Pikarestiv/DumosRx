"use client";

import { formatDateSafe } from "@/lib/utils/date-utils";
import { ClipboardList, SlidersHorizontal } from "lucide-react";
import { AUDIT_REFERENCE_TYPE, adjustmentSourceLabel, type AdjustmentGroup } from "./adjustment-derivations";

interface Props {
  groupLabel: string;
  adjustments: AdjustmentGroup[];
}

// Phone-width equivalent of the ledger's desktop grid, mirroring StockMovementMobileGroup:
// Rationale: docs/CLIENT_COMMENTS.md#block-components-stock-batch-adjustment-mobile-group-tsx-L12
export function AdjustmentMobileGroup({ groupLabel, adjustments }: Props) {
  return (
    <div className="mb-6">
      <div className="text-[11px] font-bold text-muted-foreground/70 uppercase tracking-wide mb-2">
        {groupLabel}
      </div>
      <div className="flex flex-col gap-2">
        {adjustments.map((group) => {
          const isAudit = group.source === AUDIT_REFERENCE_TYPE;
          const Icon = isAudit ? ClipboardList : SlidersHorizontal;
          const iconBg = isAudit
            ? "bg-purple-50 text-purple-600 dark:bg-purple-950/40 dark:text-purple-400"
            : "bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400";

          return (
            <div
              key={group.referenceId}
              data-testid={`adjustment-row-${group.referenceId}`}
              className="flex items-center gap-3 p-3.5 rounded-xl border border-border bg-card shadow-sm hover:bg-accent/50 transition-colors"
            >
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-semibold text-foreground truncate">
                  {group.referenceId}
                </div>
                <div className="text-[12px] text-muted-foreground truncate mt-0.5">
                  {adjustmentSourceLabel(group.source)} · {group.reason || "—"} ·{" "}
                  {group.itemCount} {group.itemCount === 1 ? "item" : "items"}
                </div>
                <div className="text-[11.5px] text-muted-foreground/70 truncate">
                  {group.date ? formatDateSafe(group.date, "HH:mm", "—") : "—"}
                  {group.note ? ` · ${group.note}` : ""}
                </div>
              </div>
              <div
                className={`text-[15px] font-bold shrink-0 ${
                  group.netQuantity < 0 ? "text-destructive" : "text-emerald-600"
                }`}
              >
                {group.netQuantity > 0 ? `+${group.netQuantity}` : group.netQuantity}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
