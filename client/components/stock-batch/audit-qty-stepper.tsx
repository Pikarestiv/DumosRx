import { Minus, Plus } from "lucide-react";
import { EditableNumberCell } from "@/components/ui/editable-number-cell";
import type { AuditItem } from "./stock-audits";
import { isAuditItemCounted } from "./audit-derivations";
import { hasAuditSyncConflict } from "./audit-sync-conflicts";
import { useConfirmAuditSyncConflict } from "@/lib/hooks/use-audit-counting";
import { AuditSyncConflictNotice } from "./audit-sync-conflict-notice";

interface AuditQtyStepperProps {
  item: AuditItem;
  blindCount?: boolean;
  isReadOnly?: boolean;
  compact?: boolean;
  onCountRow: (id: string, countedQty?: number) => void;
  onClearCount: (id: string) => void;
  onUpdateItem: (id: string, patch: Partial<AuditItem>) => void;
}

export function AuditQtyStepper({
  item,
  blindCount = false,
  isReadOnly = false,
  compact = false,
  onCountRow,
  onClearCount,
  onUpdateItem,
}: AuditQtyStepperProps) {
  const confirmSyncConflict = useConfirmAuditSyncConflict();
  const isCounted = isAuditItemCounted(item);
  const countedQty = item.countedQty ?? item.systemQty;
  const diffQty = countedQty - item.systemQty;
  const disabled = isReadOnly || Boolean(item.isDeleted);
  const canDecrease = !disabled && item.countedQty !== undefined && item.countedQty > 0;
  const showBulkHint = Boolean(item.bulkUnit && (item.unitsPerBulk ?? 1) > 1);

  if (disabled) {
    return (
      <div className="flex flex-col items-end">
        <div className="w-20 text-right px-2 py-1 text-[13px] font-semibold text-muted-foreground">
          {item.countedQty !== undefined ? item.countedQty : "—"}
        </div>
        {showBulkHint && (
          <span className="text-[10px] text-muted-foreground/80">
            1 {item.bulkUnit} = {item.unitsPerBulk} {item.baseUnit || "Unit"}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={`flex flex-col ${compact ? "items-end" : "items-stretch"} gap-0.5`}>
      <div className="inline-flex items-center gap-1">
        <button
          type="button"
          disabled={!canDecrease}
          aria-label={`Decrease counted quantity for ${item.name}`}
          onClick={() => {
            if (item.countedQty === undefined) return;
            onCountRow(item.id, Math.max(0, item.countedQty - 1));
          }}
          className="h-7 w-7 pointer-coarse:size-8 shrink-0 rounded-md border border-border bg-muted/40 flex items-center justify-center text-foreground hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Minus className="h-3 w-3" aria-hidden="true" />
        </button>
        <EditableNumberCell
          id={`audit-qty-${item.id}`}
          value={item.countedQty}
          placeholder={blindCount ? "Qty" : String(item.systemQty)}
          onCommit={(val) => onCountRow(item.id, val)}
          onClear={() => {
            onClearCount(item.id);
            onUpdateItem(item.id, {
              countedQty: undefined,
              counted: false,
            });
          }}
          parse={(raw) => parseInt(raw, 10)}
          hasError={!blindCount && isCounted && diffQty !== 0}
          widthClassName={compact ? "w-16" : "w-full min-w-[64px]"}
          ariaLabel={`Counted quantity for ${item.name}`}
        />
        <button
          type="button"
          aria-label={`Increase counted quantity for ${item.name}`}
          onClick={() => onCountRow(item.id, (item.countedQty ?? (blindCount ? 0 : item.systemQty)) + 1)}
          className="h-7 w-7 pointer-coarse:size-8 shrink-0 rounded-md border border-border bg-muted/40 flex items-center justify-center text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>
      {showBulkHint && (
        <span className="text-[10px] text-muted-foreground/80 leading-tight">
          1 {item.bulkUnit} = {item.unitsPerBulk} {item.baseUnit || "Unit"}
        </span>
      )}
      {hasAuditSyncConflict(item) && (
        <AuditSyncConflictNotice
          item={item}
          blindCount={blindCount}
          onConfirm={() => confirmSyncConflict(item.id)}
        />
      )}
    </div>
  );
}
