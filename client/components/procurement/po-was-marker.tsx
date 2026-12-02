"use client";

import type { ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { HintTooltip } from "@/components/ui/hint-tooltip";
import { changedFields, type RevertableField } from "./order-screen/po-draft-state";
import type { POLineItemDraft } from "./po-item-ledger-table";

const FIELD_NAMES: Record<RevertableField, string> = {
  bulk_quantity: "received",
  cost_price_override: "new cost",
  expiry_date: "expiry",
  lot_number: "lot/batch",
};

const EDITED_FIELD_CLASS = "border-primary/45 bg-primary/5 pl-7";

export function getWasValue(item: POLineItemDraft, field: RevertableField, baseline?: Map<string, POLineItemDraft>): string | null {
  const opened = item.id ? baseline?.get(item.id) : undefined;
  if (!opened || !changedFields(item, opened).includes(field)) return null;
  const was = opened[field];
  if (was == null || was === "") return "blank";
  return field === "expiry_date" ? String(was).split("-").reverse().join("/") : String(was);
}

interface PORevertableFieldProps {
  item: POLineItemDraft;
  field: RevertableField;
  baseline?: Map<string, POLineItemDraft>;
  onRevert?: (lineId: string, field: RevertableField) => void;
  className?: string;
  children: (editedClassName: string) => ReactNode;
}

/** Wraps one editable PO line input: once it differs from the opened order it
 * gets a tinted border and an undo icon at its left edge. */
export function PORevertableField({ item, field, baseline, onRevert, className, children }: PORevertableFieldProps) {
  const lineId = item.id;
  const was = lineId && onRevert ? getWasValue(item, field, baseline) : null;
  return (
    <div className={`relative ${className ?? ""}`}>
      {children(was === null ? "" : EDITED_FIELD_CLASS)}
      {was !== null && lineId && onRevert && (
        <HintTooltip text={`Was ${was}. Revert`}>
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Revert ${FIELD_NAMES[field]} for ${item.product_name}, was ${was}`}
            className="absolute left-1 top-1/2 -translate-y-1/2 inline-flex h-5 w-5 items-center justify-center rounded text-primary hover:bg-primary/10"
            onClick={() => onRevert(lineId, field)}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
          </button>
        </HintTooltip>
      )}
    </div>
  );
}
