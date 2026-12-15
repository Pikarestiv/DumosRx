import { Check, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CategoryCombobox } from "@/components/ui/category-combobox";
import { Label } from "@/components/ui/label";
import { ProductCombobox } from "@/components/ui/product-combobox";
import { useStore } from "@/lib/context/store-context";
import { useDuplicateProducts } from "@/lib/hooks/use-duplicate-products";
import { getCurrencySymbol } from "@/lib/utils";
import { CategoryQuickPicks } from "./category-quick-picks";
import { CurrencyInput } from "./currency-input";
import type { Product } from "./types";

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  t: (key: string) => string;
  onScanClick: () => void;
  filledFromBarcode?: string;
  lastUsedCategory?: string;
}

const NAME_EXAMPLES = new Map([
  ["restaurant", { placeholder: "Jollof rice with chicken", sized: "Chapman (Large)" }],
  ["pharmacy", { placeholder: "Panadol Extra", sized: "Panadol Extra 500mg" }],
]);
const DEFAULT_NAME_EXAMPLE = { placeholder: "Cussons Baby Lotion", sized: "Cussons Baby Lotion 200ml" };

export function ProductBasicInfoFields({
  formData,
  onInputChange,
  t,
  onScanClick,
  filledFromBarcode,
  lastUsedCategory,
}: Props) {
  const { storeProfile, storeType } = useStore();
  const { sameName } = useDuplicateProducts(formData);
  const example = NAME_EXAMPLES.get(storeType ?? "") ?? DEFAULT_NAME_EXAMPLE;

  return (
    <section className="flex flex-col gap-4">
      <h3 className="font-serif text-xl font-semibold">Basics</h3>
      <div className="space-y-1.5">
        <Label htmlFor="name">
          Name <span className="text-destructive">*</span>
        </Label>
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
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
                  onInputChange("nafdacNumber", option.nafdacNumber || "");
                  onInputChange("greenbookProductId", option.greenbookProductId ?? null);
                  if (option.category) onInputChange("category", option.category);
                }
              }}
              onClear={() => {
                onInputChange("genericName", "");
                onInputChange("manufacturer", "");
                onInputChange("strength", "");
                onInputChange("dosageForm", "");
                onInputChange("nafdacNumber", "");
                onInputChange("greenbookProductId", null);
              }}
              placeholder={`e.g. ${example.placeholder}`}
            />
          </div>
          <Button type="button" variant="secondary" size="field" className="shrink-0 gap-1.5" onClick={onScanClick} aria-label="Scan barcode">
            <ScanLine className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Scan barcode</span>
          </Button>
        </div>
        {filledFromBarcode ? (
          <p className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
            <Check className="size-3.5" aria-hidden="true" />
            Filled from barcode {filledFromBarcode}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Include the size if it matters, e.g. {example.sized}.</p>
        )}
        {sameName && (
          <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
            &ldquo;{sameName.name}&rdquo; already exists
            {sameName.category_name ? ` in ${sameName.category_name}` : ""}. Add a size or strength to tell
            them apart, or edit the existing {t("product").toLowerCase()}.
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="sellingPrice">Selling price</Label>
          <CurrencyInput
            id="sellingPrice"
            symbol={getCurrencySymbol(storeProfile?.currency)}
            value={formData.sellingPrice || ""}
            onChange={(e) => onInputChange("sellingPrice", parseFloat(e.target.value) || 0)}
            placeholder="1500"
          />
          {formData.isAddon && (
            <p className="text-sm text-muted-foreground">
              Default price. Each {storeType === "restaurant" ? "dish" : t("product").toLowerCase()} can set its own.
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="category">{t("category")}</Label>
          <CategoryCombobox
            id="category"
            value={formData.category}
            onValueChange={(val) => onInputChange("category", val)}
            lastUsed={lastUsedCategory}
            placeholder="Pick or type a new one"
          />
          <CategoryQuickPicks
            value={formData.category}
            lastUsed={lastUsedCategory}
            onPick={(name) => onInputChange("category", name)}
          />
        </div>
      </div>
    </section>
  );
}
