import { formatCurrency } from "@/lib/utils";

export const AUDIT_LEDGER_GRID_COLS =
  "grid-cols-[minmax(220px,1fr)_156px_96px_90px_132px_132px_140px]";

export const AUDIT_LEDGER_GRID_COLS_NO_COST =
  "grid-cols-[minmax(220px,1fr)_156px_96px_90px_132px_140px]";

export const AUDIT_LEDGER_GRID_COLS_BLIND =
  "grid-cols-[minmax(220px,1fr)_156px_132px_132px_140px]";

export const AUDIT_LEDGER_GRID_COLS_BLIND_NO_COST =
  "grid-cols-[minmax(220px,1fr)_156px_132px_140px]";

export function getAuditLedgerGridCols(canViewCost: boolean, blindCount = false) {
  if (blindCount) {
    return canViewCost
      ? AUDIT_LEDGER_GRID_COLS_BLIND
      : AUDIT_LEDGER_GRID_COLS_BLIND_NO_COST;
  }
  return canViewCost ? AUDIT_LEDGER_GRID_COLS : AUDIT_LEDGER_GRID_COLS_NO_COST;
}

export function getAuditLedgerColSpan(canViewCost: boolean, blindCount = false) {
  if (blindCount) {
    return canViewCost ? "col-span-5" : "col-span-4";
  }
  return canViewCost ? "col-span-7" : "col-span-6";
}

export function formatDiffCurrency(amount: number) {
  return amount > 0 ? `+${formatCurrency(amount)}` : formatCurrency(amount);
}

export function diffClassName(amount: number, hasValue = true) {
  if (!hasValue) return "text-muted-foreground";
  if (amount === 0) return "text-foreground";
  return amount > 0 ? "text-emerald-600" : "text-destructive";
}

export function diffBgClassName(amount: number) {
  if (amount === 0) return "";
  return amount > 0 ? "bg-emerald-600/10" : "bg-destructive/10";
}
