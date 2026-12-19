"use client";

import { Link2, Plus, ScanBarcode, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { useStockVisibility } from "@/lib/hooks/use-stock-visibility";
import type { ScanSheet } from "@/lib/hooks/use-pos-scan-mode";
import type { POSProduct } from "@/lib/types/product";
import { ScanModeLinkPicker } from "./scan-mode-link-picker";

interface ScanModeSheetProps {
  sheet: ScanSheet;
  products: POSProduct[];
  currencyCode?: string;
  canManageProducts: boolean;
  onLinkStart: (code: string) => void;
  onLink: (product: POSProduct, code: string) => Promise<unknown>;
  onPick: (product: POSProduct, code: string) => void;
  onSearch: () => void;
  onNewProduct: (code: string) => void;
  onClose: () => void;
}

const SHEET_TITLES: Record<ScanSheet["kind"], string> = {
  unknown: "Barcode not in your products",
  link: "Link barcode",
  matches: "Choose a product",
};

type UnknownViewProps = Pick<ScanModeSheetProps, "canManageProducts" | "onLinkStart" | "onSearch" | "onNewProduct" | "onClose"> & {
  code: string;
};

function UnknownView({ code, canManageProducts, onLinkStart, onSearch, onNewProduct, onClose }: UnknownViewProps) {
  return (
    <div className="space-y-5">
      <div className="flex gap-4">
        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <ScanBarcode className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-lg font-semibold leading-tight">{SHEET_TITLES.unknown}</p>
          <p className="mt-1 break-all font-mono text-base">{code}</p>
          {canManageProducts && (
            <p className="mt-2 text-sm text-muted-foreground">
              Link it to a product once and it will scan straight into the cart next time.
            </p>
          )}
        </div>
      </div>
      {canManageProducts && (
        <Button className="h-12 w-full rounded-2xl text-base" onClick={() => onLinkStart(code)}>
          <Link2 className="mr-2 h-5 w-5" /> Link to existing product
        </Button>
      )}
      <div className="flex gap-3">
        <Button variant="outline" className="h-11 flex-1 rounded-2xl" onClick={onSearch}>
          <Search className="mr-2 h-4 w-4" /> Search
        </Button>
        {canManageProducts && (
          <Button variant="outline" className="h-11 flex-1 rounded-2xl" onClick={() => onNewProduct(code)}>
            <Plus className="mr-2 h-4 w-4" /> New product
          </Button>
        )}
      </div>
      <Button variant="ghost" className="w-full rounded-2xl font-semibold text-primary" onClick={onClose}>
        Skip and keep scanning
      </Button>
    </div>
  );
}

type MatchesViewProps = Pick<ScanModeSheetProps, "currencyCode" | "onPick" | "onClose"> & { code: string; matches: POSProduct[] };

function MatchesView({ code, matches, currencyCode, onPick, onClose }: MatchesViewProps) {
  const displayName = useDisplayName();
  const { canSeeQuantities } = useStockVisibility();
  return (
    <div className="space-y-4">
      <div>
        <p className="text-lg font-semibold">{SHEET_TITLES.matches}</p>
        <p className="text-sm text-muted-foreground">
          <span className="font-mono text-foreground">{code}</span> is on more than one product.
        </p>
      </div>
      <ul className="max-h-[40vh] overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
        {matches.map((product) => (
          <li key={product.id}>
            <button
              type="button"
              onClick={() => onPick(product, code)}
              className="flex w-full items-center gap-3 rounded-lg px-1 py-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{displayName(product.name)}</span>
              {canSeeQuantities && product.track_stock !== false && (
                <span className="shrink-0 text-xs text-muted-foreground">{product.stock} in stock</span>
              )}
              <span className="shrink-0 text-sm">{formatCurrency(product.unit_price, currencyCode)}</span>
            </button>
          </li>
        ))}
      </ul>
      <Button variant="ghost" className="w-full rounded-2xl" onClick={onClose}>
        Skip and keep scanning
      </Button>
    </div>
  );
}

export function ScanModeSheet(props: ScanModeSheetProps) {
  const { sheet, onClose } = props;
  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/50 lg:items-center lg:justify-center lg:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={SHEET_TITLES[sheet.kind]}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85%] w-full flex-col rounded-t-3xl border border-slate-200 bg-white px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-foreground shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:max-w-lg lg:rounded-3xl lg:p-6"
      >
        <span aria-hidden="true" className="mx-auto mb-4 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700 lg:hidden" />
        {sheet.kind === "unknown" && (
          <UnknownView
            code={sheet.code}
            canManageProducts={props.canManageProducts}
            onLinkStart={props.onLinkStart}
            onSearch={props.onSearch}
            onNewProduct={props.onNewProduct}
            onClose={onClose}
          />
        )}
        {sheet.kind === "matches" && (
          <MatchesView
            code={sheet.code}
            matches={sheet.matches}
            currencyCode={props.currencyCode}
            onPick={props.onPick}
            onClose={onClose}
          />
        )}
        {sheet.kind === "link" && (
          <ScanModeLinkPicker
            code={sheet.code}
            products={props.products}
            currencyCode={props.currencyCode}
            onLink={props.onLink}
            onCancel={onClose}
          />
        )}
      </div>
    </div>
  );
}
