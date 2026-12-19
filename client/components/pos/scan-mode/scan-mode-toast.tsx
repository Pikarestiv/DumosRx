"use client";

import { Check, AlertTriangle } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { useStockVisibility } from "@/lib/hooks/use-stock-visibility";
import type { ScanToastState } from "@/lib/hooks/use-pos-scan-mode";

interface ScanModeToastProps {
  toast: ScanToastState | null;
  currencyCode?: string;
  onUndo: () => void;
  onLink?: (code: string) => void;
}

function useToastText(toast: ScanToastState, currencyCode?: string): { title: string; detail: string } {
  const displayName = useDisplayName();
  const { canSeeQuantities } = useStockVisibility();
  const { outcome } = toast;
  switch (outcome.kind) {
    case "added":
      return {
        title: `Added ${displayName(outcome.product.name)}`,
        detail: `${formatCurrency(outcome.product.unit_price, currencyCode)} · now ${outcome.change.quantity} in cart`,
      };
    case "unknown":
      return { title: "Barcode not in your products", detail: outcome.code };
    case "out_of_stock":
      return { title: "Out of stock", detail: displayName(outcome.product.name) };
    case "insufficient_stock":
      return {
        title: canSeeQuantities ? `Only ${outcome.available} left` : "Not enough stock",
        detail: displayName(outcome.product.name),
      };
    case "addon_only":
      return { title: "Add-ons can't be sold on their own", detail: displayName(outcome.product.name) };
  }
}

function ToastBody({ toast, currencyCode, onUndo, onLink }: ScanModeToastProps & { toast: ScanToastState }) {
  const { title, detail } = useToastText(toast, currencyCode);
  const success = toast.outcome.kind === "added";
  return (
    <div className="flex items-center gap-3 rounded-3xl border border-slate-200 bg-white px-4 py-3 text-foreground shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <span
        aria-hidden="true"
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white",
          success ? "bg-emerald-600" : "bg-destructive",
        )}
      >
        {success ? <Check className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{title}</p>
        <p className={cn("truncate text-xs text-muted-foreground", toast.outcome.kind === "unknown" && "font-mono")}>
          {detail}
        </p>
      </div>
      {toast.outcome.kind === "unknown" && onLink && (
        <button
          type="button"
          onClick={() => toast.outcome.kind === "unknown" && onLink(toast.outcome.code)}
          className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-primary outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
        >
          Link
        </button>
      )}
      {success && (
        <button
          type="button"
          onClick={onUndo}
          className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-primary outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
        >
          Undo
        </button>
      )}
    </div>
  );
}

export function ScanModeToast({ toast, ...rest }: ScanModeToastProps) {
  return (
    <div role="status" aria-live="polite" className="min-h-0">
      {toast && <ToastBody key={toast.id} toast={toast} {...rest} />}
    </div>
  );
}
