import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldLabel } from "./field-label";
import { SearchableInput } from "@/components/ui/searchable-input";
import { Switch } from "@/components/ui/switch";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { toast } from "sonner";
import { useMemo } from "react";
import { useProductList } from "@/lib/hooks/use-product-list";
import { useStore } from "@/lib/context/store-context";
import { ProductBarcodeField } from "./product-barcode-field";
import { NafdacNumberField } from "./nafdac-number-field";
import type { Product } from "./types";
import type { ProductSuggestions } from "./product-form-fields";
import type { SelectedProduct } from "@/components/ui/product-combobox";

type BarcodeProps = Omit<ComponentProps<typeof ProductBarcodeField>, "formData" | "onInputChange" | "t">;

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  isPharmacy: boolean;
  suggestions: ProductSuggestions;
  t: (key: string) => string;
  isOpen: boolean;
  onToggle: () => void;
  barcode: BarcodeProps;
  onNafdacPick: (option: SelectedProduct) => void;
  filledCount: number;
}

const SIZE_GROUP_STORE_TYPES = new Set(["restaurant", "fashion", "beauty", "general"]);

function detailsSummary(storeType: string | undefined, isPharmacy: boolean) {
  if (isPharmacy) return "Strength, generic name, prescription, barcode, manufacturer, online store";
  if (storeType === "restaurant") return "Size, barcode, where it's kept, online store";
  return "Size, barcode, manufacturer, where it's kept, online store";
}

export function ProductAdditionalDetailsFields({
  formData,
  onInputChange,
  isPharmacy,
  suggestions,
  t,
  isOpen,
  onToggle,
  barcode,
  onNafdacPick,
  filledCount,
}: Props) {
  const { canUseEcommerce, getUpgradeMessage } = useFeatureGate();
  const { storeType } = useStore();
  const { data: catalog = [] } = useProductList();
  const groupNames = useMemo(
    () => Array.from(new Set(catalog.map((p) => p.variant_group?.trim()).filter((g): g is string => Boolean(g)))).sort(),
    [catalog],
  );
  const status = [
    filledCount > 0 ? `${filledCount} filled` : null,
    formData.barcode?.trim() ? "Barcode added" : null,
    `Online: ${formData.showOnline ? "shown" : "hidden"}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800">
      <h3>
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={onToggle}
          className="flex w-full items-center justify-between gap-3 rounded-xl p-3.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-4 dark:hover:bg-slate-800/40"
        >
          <span className="flex flex-col gap-0.5">
            <span className="text-base font-semibold">More details</span>
            <span className="text-sm text-muted-foreground">{detailsSummary(storeType, isPharmacy)}</span>
          </span>
          <span className="flex shrink-0 items-center gap-3">
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {status}
            </span>
            <ChevronDown
              className={cn("size-5 text-muted-foreground transition-transform", isOpen && "rotate-180")}
              aria-hidden="true"
            />
          </span>
        </button>
      </h3>

      <div
        inert={!isOpen}
        className={cn(
          "grid grid-cols-1 gap-4 px-3.5 transition-all sm:px-4 md:grid-cols-2",
          isOpen
            ? "opacity-100 overflow-visible border-t border-slate-200 pt-4 pb-5 dark:border-slate-800"
            : "max-h-0 opacity-0 overflow-hidden m-0",
        )}
      >
        <div className="space-y-1.5">
          <FieldLabel
            htmlFor="strength"
            hint="Optional size or strength, e.g. 500mg or 1L. Shown on the product card. You can also put it in the name."
          >
            {storeType === "restaurant" ? "Size" : "Strength / Size"}
          </FieldLabel>
          <SearchableInput
            id="strength"
            value={formData.strength}
            onValueChange={(val) => onInputChange("strength", val)}
            options={isPharmacy ? suggestions.strengths : ["Small", "Medium", "Large", "1kg", "500g", "1L", "500ml"]}
            placeholder={isPharmacy ? "e.g. 500mg" : "e.g. Large, 50cl"}
          />
        </div>

        {SIZE_GROUP_STORE_TYPES.has(storeType ?? "") && (
          <div className="space-y-1.5">
            <Label htmlFor="variantGroup">A size of which {t("product").toLowerCase()}?</Label>
            <SearchableInput
              id="variantGroup"
              options={groupNames}
              value={formData.variantGroup || ""}
              onValueChange={(val) => onInputChange("variantGroup", val)}
              placeholder="e.g. Margherita"
            />
            <p className="text-sm leading-snug text-muted-foreground">
              Type the {t("product").toLowerCase()} name, e.g. Margherita, or pick an existing one. Items with the same
              name show as sizes of one {t("product").toLowerCase()} and use one online listing.
            </p>
          </div>
        )}

        {isPharmacy && (
          <div className="space-y-1.5">
            <FieldLabel htmlFor="dosageForm" hint="How the medicine is taken, e.g. Tablet, Syrup, Capsule, Injection.">
              Dosage Form
            </FieldLabel>
            <SearchableInput
              id="dosageForm"
              options={suggestions.dosageForms || []}
              value={formData.dosageForm}
              onValueChange={(val) => onInputChange("dosageForm", val)}
              placeholder="Select or type dosage form"
            />
          </div>
        )}

        {isPharmacy && (
          <div className="space-y-1.5 md:col-span-2">
            <FieldLabel
              htmlFor="genericName"
              hint="The active ingredient, e.g. Paracetamol. Helps staff find alternatives when a brand is out of stock."
            >
              Generic Name
            </FieldLabel>
            <SearchableInput
              id="genericName"
              value={formData.genericName}
              onValueChange={(val) => onInputChange("genericName", val)}
              options={suggestions.generics || []}
              placeholder="e.g. Acetaminophen"
            />
          </div>
        )}

        <ProductBarcodeField formData={formData} onInputChange={onInputChange} t={t} {...barcode} />

        {storeType !== "restaurant" && (
          <>
            <div className="space-y-1.5">
              <FieldLabel htmlFor="manufacturer" hint="The company that makes the product.">
                Manufacturer
              </FieldLabel>
              <SearchableInput
                id="manufacturer"
                options={suggestions.manufacturers}
                value={formData.manufacturer}
                onValueChange={(val) => onInputChange("manufacturer", val)}
                placeholder="Select or type manufacturer"
              />
            </div>

            <NafdacNumberField
              formData={formData}
              onInputChange={onInputChange}
              onPick={onNafdacPick}
              label={t("registration_number")}
              isPharmacy={isPharmacy}
            />
          </>
        )}

        <div className="space-y-1.5">
          <FieldLabel
            htmlFor="location"
            hint="Shelf or storage bin(s). Separate multiple places with commas (e.g. Shelf A2, Back Store, Fridge 1)."
          >
            Where it&apos;s kept
          </FieldLabel>
          <Input
            id="location"
            value={formData.location || ""}
            onChange={(e) => onInputChange("location", e.target.value)}
            placeholder="e.g. Fridge 1, Back store"
          />
        </div>

        {isPharmacy && (
          <div className="flex flex-row flex-wrap items-center gap-6 pt-1 md:col-span-2">
            <div className="flex items-center gap-2">
              <FieldLabel
                htmlFor="requiresPrescription"
                className="cursor-pointer whitespace-nowrap"
                hint="Marks this as a prescription-only medicine."
              >
                Requires Prescription (Rx)
              </FieldLabel>
              <Switch
                id="requiresPrescription"
                checked={formData.requiresPrescription}
                onCheckedChange={(checked) => onInputChange("requiresPrescription", checked)}
              />
            </div>
            <div className="flex items-center gap-2">
              <FieldLabel htmlFor="isControlled" className="cursor-pointer whitespace-nowrap" hint="Flags this as a controlled substance.">
                Controlled Substance
              </FieldLabel>
              <Switch
                id="isControlled"
                checked={formData.isControlled}
                onCheckedChange={(checked) => onInputChange("isControlled", checked)}
              />
            </div>
          </div>
        )}

        <div className="flex items-start justify-between gap-4 pt-1 md:col-span-2">
          <div className="flex flex-col gap-0.5">
            <Label htmlFor="showOnline" className="cursor-pointer">
              Show on online store
            </Label>
            <span className="text-sm text-muted-foreground">
              {formData.isControlled
                ? "Controlled substances can't be sold in your online store."
                : "Your online store also has to be on in Settings."}
            </span>
          </div>
          <Switch
            id="showOnline"
            checked={formData.showOnline}
            disabled={formData.isControlled}
            onCheckedChange={(checked) => {
              if (checked && !canUseEcommerce) {
                toast.error(getUpgradeMessage("store_url", "Upgrade to a premium plan to sell this product on your online store."));
                return;
              }
              onInputChange("showOnline", checked);
            }}
          />
        </div>
      </div>
    </section>
  );
}
