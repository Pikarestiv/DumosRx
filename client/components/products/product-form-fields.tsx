import { useState } from "react";
import { toast } from "sonner";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { useStore } from "@/lib/context/store-context";
import { CameraScannerDialog } from "@/components/pos/camera-scanner-dialog";
import type { EditableAddonRow } from "./add-product-form-state";
import type { Product } from "./types";
import { ProductKindPicker } from "./product-kind-picker";
import { ProductBasicInfoFields } from "./product-basic-info-fields";
import { ProductStockFields } from "./product-stock-fields";
import { MenuItemAddonFields } from "./product-menu-item-fields";
import { ProductAdditionalDetailsFields } from "./product-additional-details-fields";
import { useBarcodePrefill } from "./use-barcode-prefill";

export interface ProductSuggestions {
  names: string[];
  generics?: string[];
  categories: string[];
  dosageForms?: string[];
  manufacturers: string[];
  suppliers: string[];
  strengths: string[];
}

interface ProductFormFieldsProps {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  isPharmacy: boolean;
  lastUsedCategory?: string;
  suggestions: ProductSuggestions;
  t: (key: string) => string;
  addons?: EditableAddonRow[];
  onAddonsChange?: (next: EditableAddonRow[]) => void;
}

function readDetailsOpen(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.productFormDetailsOpen) === "1";
  } catch {
    return false;
  }
}

export function ProductFormFields({
  formData,
  onInputChange,
  isPharmacy,
  lastUsedCategory,
  suggestions,
  t,
  addons = [],
  onAddonsChange,
}: ProductFormFieldsProps) {
  const { storeType } = useStore();
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(readDetailsOpen);
  const prefill = useBarcodePrefill({
    formData,
    onInputChange,
    isPharmacy,
    storeType,
    onAdditionalFieldsFilled: () => setIsDetailsOpen(true),
  });

  const toggleDetails = () => {
    const next = !isDetailsOpen;
    setIsDetailsOpen(next);
    try {
      localStorage.setItem(STORAGE_KEYS.productFormDetailsOpen, next ? "1" : "0");
    } catch {}
  };

  return (
    <div className="flex flex-col gap-7">
      <ProductKindPicker formData={formData} onInputChange={onInputChange} isAddonLocked={addons.length > 0} />

      <ProductBasicInfoFields
        formData={formData}
        onInputChange={onInputChange}
        t={t}
        lastUsedCategory={lastUsedCategory}
        onScanClick={() => setIsScannerOpen(true)}
        filledFromBarcode={prefill.filledFromBarcode}
      />

      <ProductStockFields formData={formData} onInputChange={onInputChange} />

      <MenuItemAddonFields
        formData={formData}
        addons={addons}
        onAddonsChange={onAddonsChange}
      />

      <ProductAdditionalDetailsFields
        formData={formData}
        onInputChange={onInputChange}
        isPharmacy={isPharmacy}
        suggestions={suggestions}
        t={t}
        isOpen={isDetailsOpen}
        onToggle={toggleDetails}
        barcode={{
          onScanClick: () => setIsScannerOpen(true),
          onBarcodeCommit: prefill.applyBarcodeOrGs1,
          onBarcodeLookupClick: () => void prefill.runOptionalPrefill(formData.barcode, true),
          isLookingUpBarcode: prefill.isLookingUpBarcode,
        }}
      />

      <CameraScannerDialog
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={(barcode) => {
          const normalized = prefill.applyBarcodeOrGs1(barcode);
          setIsScannerOpen(false);
          toast.success("Barcode scanned successfully");
          if (!prefill.hasName()) void prefill.runOptionalPrefill(normalized, false);
        }}
      />
    </div>
  );
}
