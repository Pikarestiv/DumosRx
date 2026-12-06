import { Input } from "@/components/ui/input";
import { ProductCombobox } from "@/components/ui/product-combobox";
import { CategoryCombobox } from "@/components/ui/category-combobox";
import { Button } from "@/components/ui/button";
import { Loader2, ScanLine, Sparkles } from "lucide-react";
import type { Product } from "./types";
import { FieldLabel } from "./field-label";
import { getCurrencySymbol } from "@/lib/utils";
import { useStore } from "@/lib/context/store-context";
import { useDuplicateProducts } from "@/lib/hooks/use-duplicate-products";

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  isPharmacy: boolean;
  t: (key: string) => string;
  onScanClick: () => void;
  onBarcodeCommit?: (raw: string) => void;
  onBarcodeLookupClick?: () => void;
  isLookingUpBarcode?: boolean;
  lastUsedCategory?: string;
  isDetailsOpen?: boolean;
  onOpenAdditionalDetails?: () => void;
}

export function ProductBasicInfoFields({
  formData,
  onInputChange,
  isPharmacy,
  t,
  onScanClick,
  onBarcodeCommit,
  onBarcodeLookupClick,
  isLookingUpBarcode = false,
  lastUsedCategory,
  isDetailsOpen = true,
  onOpenAdditionalDetails,
}: Props) {
  const { storeProfile } = useStore();
  const currencySymbol = getCurrencySymbol(storeProfile?.currency);
  const { sameName, sameBarcode } = useDuplicateProducts(formData);

  return (
    <div className="space-y-4">
      <h3 className="font-serif font-bold text-lg border-b pb-2">
        Basic Information
      </h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pl-[1px]">
        <div className="space-y-2">
          <FieldLabel
            htmlFor="name"
            hint={`What you and your customers call it. Put the size or strength in the name if that is how you spot it quickly, e.g. ${isPharmacy ? "Panadol Extra 500mg" : "Cussons Baby Lotion 200ml"}.`}
          >
            {t("product")} Name *
          </FieldLabel>
          <ProductCombobox
            id="name"
            value={formData.name}
            showCreateNewOption={false}
            onChange={(option) => {
              onInputChange("name", option.name);
              if (option.source === "local" || option.source === "global") {
                onInputChange("genericName", option.generic_name || "");
                onInputChange("manufacturer", option.manufacturer || "");
                onInputChange("strength", option.strength || "");
                onInputChange("dosageForm", option.dosageForm || "");
                if (option.category) {
                  onInputChange("category", option.category);
                }
              }
            }}
            onClear={() => {
              onInputChange("genericName", "");
              onInputChange("manufacturer", "");
              onInputChange("strength", "");
              onInputChange("dosageForm", "");
            }}
            placeholder={`e.g., ${isPharmacy ? "Panadol Extra" : "Product Name"}`}
          />
          {sameName && (
            <p role="status" className="text-[12px] text-amber-700 dark:text-amber-400">
              &ldquo;{sameName.name}&rdquo; already exists
              {sameName.category_name ? ` in ${sameName.category_name}` : ""}. Add a size or strength to tell
              them apart, or edit the existing {t("product").toLowerCase()}.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <FieldLabel
            htmlFor="category"
            hint="Groups similar products for filtering and reports, e.g. Perfumes, Antibiotics, Drinks."
          >
            {t("category")}
          </FieldLabel>
          <CategoryCombobox
            id="category"
            value={formData.category}
            onValueChange={(val) => onInputChange("category", val)}
            lastUsed={lastUsedCategory}
          />
        </div>

        <div className="space-y-2">
          <FieldLabel
            htmlFor="sellingPrice"
            hint="What a customer pays for one base unit (see Packaging & Units below)."
          >
            Selling Price ({currencySymbol})
          </FieldLabel>
          <Input
            id="sellingPrice"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={formData.sellingPrice || ""}
            onChange={(e) =>
              onInputChange("sellingPrice", parseFloat(e.target.value) || 0)
            }
            placeholder="e.g., 1500"
          />
        </div>

        {formData.trackStock !== false ? (
          <div className="space-y-2">
            <FieldLabel
              htmlFor="reorderLevel"
              hint="You'll be alerted when stock falls to or below this number. Always entered in base units (see Packaging & Units below), not bulk units."
            >
              Reorder Level{" "}
              {formData.baseUnit ? `(in ${formData.baseUnit}s)` : "(in base units)"}
            </FieldLabel>
            <Input
              id="reorderLevel"
              type="number"
              inputMode="decimal"
              min="0"
              value={formData.reorderLevel || ""}
              onChange={(e) =>
                onInputChange("reorderLevel", parseInt(e.target.value) || 0)
              }
              placeholder="e.g., 10"
            />
          </div>
        ) : (
          <div className="space-y-1.5 flex flex-col justify-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 px-3 py-2.5 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Made to order (stock tracking off)</p>
            <p>
              Reorder levels do not apply.
              {!isDetailsOpen && onOpenAdditionalDetails && (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={onOpenAdditionalDetails}
                    className="font-semibold text-primary hover:underline"
                  >
                    Set estimated unit cost or enable tracking
                  </button>
                </>
              )}
            </p>
          </div>
        )}

        <div className="space-y-2 md:col-span-2">
          <FieldLabel
            htmlFor="barcode"
            hint="Scan EAN/UPC or GS1 2D DataMatrix codes. Use Lookup to optionally prefill missing details when found."
          >
            Barcode (Optional)
          </FieldLabel>
          <div className="flex gap-2">
            <Input
              id="barcode"
              value={formData.barcode}
              onChange={(e) => onInputChange("barcode", e.target.value)}
              onBlur={(e) => onBarcodeCommit?.(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !onBarcodeCommit) return;
                e.preventDefault();
                onBarcodeCommit(e.currentTarget.value);
              }}
              placeholder="Scan or type EAN / UPC / GS1 barcode"
            />
            {onBarcodeLookupClick && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0 h-9 px-3 gap-1.5 text-xs"
                onClick={onBarcodeLookupClick}
                disabled={
                  !formData.barcode?.trim() ||
                  Boolean(sameBarcode) ||
                  isLookingUpBarcode
                }
                aria-label="Lookup product details from barcode"
                title="Lookup optional product details from barcode"
              >
                {isLookingUpBarcode ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                )}
                <span>Lookup</span>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="shrink-0"
              onClick={onScanClick}
              aria-label="Scan barcode with camera"
              title="Scan Barcode"
            >
              <ScanLine className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
          {sameBarcode && (
            <p role="alert" className="text-[12px] text-destructive">
              This barcode already belongs to &ldquo;{sameBarcode.name}&rdquo;. Each barcode can only be on one{" "}
              {t("product").toLowerCase()}.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
