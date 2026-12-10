import { Loader2, ScanLine, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDuplicateProducts } from "@/lib/hooks/use-duplicate-products";
import type { Product } from "./types";

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  t: (key: string) => string;
  onScanClick: () => void;
  onBarcodeCommit: (raw: string) => void;
  onBarcodeLookupClick: () => void;
  isLookingUpBarcode: boolean;
}

export function ProductBarcodeField({
  formData,
  onInputChange,
  t,
  onScanClick,
  onBarcodeCommit,
  onBarcodeLookupClick,
  isLookingUpBarcode,
}: Props) {
  const { sameBarcode } = useDuplicateProducts(formData);

  return (
    <div className="space-y-1.5 md:col-span-2">
      <Label htmlFor="barcode">Barcode</Label>
      <div className="flex gap-2">
        <Input
          id="barcode"
          value={formData.barcode}
          onChange={(e) => onInputChange("barcode", e.target.value)}
          onBlur={(e) => onBarcodeCommit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.metaKey || e.ctrlKey) return;
            e.preventDefault();
            onBarcodeCommit(e.currentTarget.value);
          }}
          placeholder="Scan or type EAN / UPC / GS1"
        />
        <Button
          type="button"
          variant="outline"
          size="field"
          className="shrink-0 gap-1.5"
          onClick={onBarcodeLookupClick}
          disabled={!formData.barcode?.trim() || Boolean(sameBarcode) || isLookingUpBarcode}
          aria-label="Lookup product details from barcode"
        >
          {isLookingUpBarcode ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
          )}
          <span>Look up</span>
        </Button>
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
          {t("product").toLowerCase()}.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          For packaged items. Look up fills in the name and {t("category").toLowerCase()} for you.
        </p>
      )}
    </div>
  );
}
