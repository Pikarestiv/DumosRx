import { Loader2, RotateCw, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDuplicateProducts } from "@/lib/hooks/use-duplicate-products";
import { OpenProductLink } from "./open-product-link";
import type { BarcodeLookupState } from "./use-barcode-prefill";
import type { Product } from "./types";

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  t: (key: string) => string;
  onScanClick: () => void;
  onBarcodeCommit: (raw: string, lookupNow: boolean) => void;
  onBarcodeTyped: (raw: string) => void;
  onRetryLookup: () => void;
  onOpenExisting: () => void;
  lookup: BarcodeLookupState | null;
}

const STATUS_TEXT = new Map([
  ["looking", "Looking up this barcode…"],
  ["none", "No match found — you can still save"],
  ["failed", "Couldn’t look up — you can still save"],
]);

export function ProductBarcodeField({
  formData,
  onInputChange,
  t,
  onScanClick,
  onBarcodeCommit,
  onBarcodeTyped,
  onRetryLookup,
  onOpenExisting,
  lookup,
}: Props) {
  const { sameBarcode } = useDuplicateProducts(formData);
  const status = lookup && lookup.code === formData.barcode.trim() && lookup.origin !== "name" ? lookup.status : null;
  const canRetry = status === "none" || status === "failed";

  return (
    <div className="space-y-1.5 md:col-span-2">
      <Label htmlFor="barcode">Barcode</Label>
      <div className="flex gap-2">
        <Input
          id="barcode"
          value={formData.barcode}
          onChange={(e) => {
            onInputChange("barcode", e.target.value);
            onBarcodeTyped(e.target.value);
          }}
          onBlur={(e) => onBarcodeCommit(e.target.value, false)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.metaKey || e.ctrlKey) return;
            e.preventDefault();
            onBarcodeCommit(e.currentTarget.value, true);
          }}
          placeholder="Scan or type EAN / UPC / GS1"
        />
        {canRetry && (
          <Button type="button" variant="outline" size="field" className="shrink-0 gap-1.5" onClick={onRetryLookup}>
            <RotateCw className="size-3.5" aria-hidden="true" />
            <span>Look up again</span>
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="field-icon"
          className="shrink-0"
          onClick={onScanClick}
          aria-label="Scan barcode with camera"
        >
          <ScanLine className="size-4" aria-hidden="true" />
        </Button>
      </div>
      {sameBarcode ? (
        <p role="alert" className="text-xs text-destructive">
          This barcode already belongs to &ldquo;{sameBarcode.name}&rdquo;. Each barcode can only be on one{" "}
          {t("product").toLowerCase()}. <OpenProductLink productId={sameBarcode.id} onNavigate={onOpenExisting} />
        </p>
      ) : status && STATUS_TEXT.has(status) ? (
        <p role="status" className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {status === "looking" && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
          {STATUS_TEXT.get(status)}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          For packaged items. Scan or type it and the name and {t("category").toLowerCase()} fill in for you.
        </p>
      )}
    </div>
  );
}
