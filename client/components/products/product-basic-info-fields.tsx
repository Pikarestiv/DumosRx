import { ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CategoryCombobox } from "@/components/ui/category-combobox";
import { Label } from "@/components/ui/label";
import { ProductCombobox } from "@/components/ui/product-combobox";
import { useStore } from "@/lib/context/store-context";
import { useDuplicateProducts } from "@/lib/hooks/use-duplicate-products";
import { getCurrencySymbol } from "@/lib/utils";
import { CategoryQuickPicks } from "./category-quick-picks";
import { CurrencyInput } from "./currency-input";
import { NameFieldStatus } from "./name-field-status";
import type { useIdentifierEntry } from "./use-identifier-entry";
import type { Product } from "./types";

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  t: (key: string) => string;
  onScanClick: () => void;
  entry: ReturnType<typeof useIdentifierEntry>;
  onOpenExisting: () => void;
  lastUsedCategory?: string;
}

const NAME_EXAMPLES = new Map([
  ["restaurant", { placeholder: "e.g. Jollof rice with chicken", sized: "Chapman (Large)" }],
  ["pharmacy", { placeholder: "Name, NAFDAC no. or barcode", sized: "Panadol Extra 500mg" }],
]);
const DEFAULT_NAME_EXAMPLE = { placeholder: "Name or barcode", sized: "Cussons Baby Lotion 200ml" };

export function ProductBasicInfoFields({
  formData,
  onInputChange,
  t,
  onScanClick,
  entry,
  onOpenExisting,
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
              suggestOnEmpty={false}
              extraOptions={entry.nameOptions}
              onChange={(option) => {
                if (option.source !== "new") {
                  entry.pickOption(option, "name");
                  return;
                }
                onInputChange("name", option.name);
                entry.onNameTyped(option.name);
              }}
              onClear={entry.clearName}
              placeholder={example.placeholder}
            />
          </div>
          <Button type="button" variant="secondary" size="field" className="shrink-0 gap-1.5" onClick={onScanClick} aria-label="Scan barcode">
            <ScanLine className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Scan barcode</span>
          </Button>
        </div>
        <NameFieldStatus
          entry={entry}
          hint={`Include the size if it matters, e.g. ${example.sized}.`}
          onOpenExisting={onOpenExisting}
        />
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
            placeholder="e.g. 1500"
            className="placeholder:text-muted-foreground/60"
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
