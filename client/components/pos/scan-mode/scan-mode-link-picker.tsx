"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";
import { useDisplayName } from "@/lib/hooks/use-uppercase-display";
import { BarcodeInUseError } from "@/lib/pos/link-scanned-barcode";
import type { POSProduct } from "@/lib/types/product";

const RESULT_LIMIT = 20;

interface ScanModeLinkPickerProps {
  code: string;
  products: POSProduct[];
  currencyCode?: string;
  onLink: (product: POSProduct, code: string) => Promise<unknown>;
  onCancel: () => void;
}

export function ScanModeLinkPicker({ code, products, currencyCode, onLink, onCancel }: ScanModeLinkPickerProps) {
  const displayName = useDisplayName();
  const [search, setSearch] = useState("");
  const [replacing, setReplacing] = useState<POSProduct | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const results = useMemo(() => {
    const term = search.trim().toLowerCase();
    const sellable = products.filter((p) => !p.is_addon);
    const matching = term
      ? sellable.filter((p) => `${p.name} ${p.generic_name ?? ""}`.toLowerCase().includes(term))
      : sellable;
    return matching.slice(0, RESULT_LIMIT);
  }, [products, search]);

  const link = async (product: POSProduct) => {
    setSaving(true);
    setError(null);
    try {
      await onLink(product, code);
    } catch (err) {
      setError(err instanceof BarcodeInUseError ? err.message : "The barcode could not be saved. Try again.");
      setReplacing(null);
    } finally {
      setSaving(false);
    }
  };

  if (replacing) {
    return (
      <div className="space-y-4">
        <p className="text-base font-semibold">Replace the barcode on {displayName(replacing.name)}?</p>
        <p className="text-sm text-muted-foreground">
          It has <span className="font-mono text-foreground">{replacing.barcode}</span>. Linking replaces it with{" "}
          <span className="font-mono text-foreground">{code}</span>, so the old barcode will no longer scan.
        </p>
        <div className="flex gap-3">
          <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setReplacing(null)} disabled={saving}>
            Cancel
          </Button>
          <Button className="flex-1 rounded-xl" onClick={() => void link(replacing)} disabled={saving}>
            Replace and add
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div>
        <p className="text-base font-semibold">Link barcode to a product</p>
        <p className="font-mono text-sm text-muted-foreground">{code}</p>
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          autoFocus
          aria-label="Search products to link"
          placeholder="Search products"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-11 rounded-xl pl-9"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <ul className="max-h-[40vh] min-h-0 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
        {results.map((product) => (
          <li key={product.id}>
            <button
              type="button"
              disabled={saving}
              onClick={() => (product.barcode ? setReplacing(product) : void link(product))}
              className="flex w-full items-center gap-3 rounded-lg px-1 py-2.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring cursor-pointer disabled:opacity-50"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{displayName(product.name)}</span>
                {product.barcode && (
                  <span className="block truncate font-mono text-xs text-muted-foreground">{product.barcode}</span>
                )}
              </span>
              <span className="shrink-0 text-sm">{formatCurrency(product.unit_price, currencyCode)}</span>
            </button>
          </li>
        ))}
        {results.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No products found.</li>}
      </ul>
      <Button variant="ghost" className="rounded-xl" onClick={onCancel} disabled={saving}>
        Cancel
      </Button>
    </div>
  );
}
