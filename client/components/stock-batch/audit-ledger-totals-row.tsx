import { isAuditLensActive, type AuditCountStatus } from "./audit-derivations";
import {
  diffBgClassName,
  diffClassName,
  formatDiffCurrency,
  getAuditLedgerGridCols,
} from "./audit-ledger-format";

interface AuditLedgerTotalsRowProps {
  totals: { diffQty: number; diffCost: number; diffSelling: number };
  selectedCategory: string;
  selectedLocation?: string;
  countStatus: AuditCountStatus;
  search: string;
  canViewCost?: boolean;
}

export function AuditLedgerTotalsRow({
  totals,
  selectedCategory,
  selectedLocation,
  countStatus,
  search,
  canViewCost = true,
}: AuditLedgerTotalsRowProps) {
  const gridCols = getAuditLedgerGridCols(canViewCost, false);
  return (
    <div
      role="row"
      className={`grid ${gridCols} border-t-2 border-border font-semibold`}
    >
      <div
        role="cell"
        className="px-3 py-2 sticky left-0 z-10 bg-muted text-muted-foreground text-[11px] uppercase"
      >
        Totals
        {isAuditLensActive({
          category: selectedCategory,
          location: selectedLocation,
          status: countStatus,
          search,
        })
          ? " (filtered)"
          : ""}
      </div>
      <div role="cell" className="px-3 py-2" />
      <div role="cell" className="px-3 py-2" />
      <div
        role="cell"
        className={`px-3 py-2 text-right flex items-center justify-end ${diffClassName(totals.diffQty)} ${diffBgClassName(totals.diffQty)}`}
      >
        {totals.diffQty > 0 ? `+${totals.diffQty}` : totals.diffQty}
      </div>
      {canViewCost && (
        <div
          role="cell"
          className={`px-3 py-2 text-right flex items-center justify-end text-[11.5px] ${diffClassName(totals.diffCost)} ${diffBgClassName(totals.diffCost)}`}
        >
          {formatDiffCurrency(totals.diffCost)}
        </div>
      )}
      <div
        role="cell"
        className={`px-3 py-2 text-right flex items-center justify-end text-[11.5px] ${diffClassName(totals.diffSelling)} ${diffBgClassName(totals.diffSelling)}`}
      >
        {formatDiffCurrency(totals.diffSelling)}
      </div>
      <div role="cell" className="px-3 py-2" />
    </div>
  );
}
