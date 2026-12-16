import { useState } from "react";
import { toast } from "sonner";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { CameraScannerDialog } from "@/components/pos/camera-scanner-dialog";
import type { EditableAddonRow } from "./add-product-form-state";
import type { Product } from "./types";
import { ProductKindPicker } from "./product-kind-picker";
import { ProductBasicInfoFields } from "./product-basic-info-fields";
import { ProductStockFields } from "./product-stock-fields";
import { MenuItemAddonFields } from "./product-menu-item-fields";
import { ProductAdditionalDetailsFields } from "./product-additional-details-fields";
import { useIdentifierEntry } from "./use-identifier-entry";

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
  onOpenExisting?: () => void;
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
  onOpenExisting = () => {},
}: ProductFormFieldsProps) {
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(readDetailsOpen);
  const entry = useIdentifierEntry(formData, onInputChange, isPharmacy);
  const { lookup } = entry;

  const toggleDetails = () => {
    const next = !isDetailsOpen;
    setIsDetailsOpen(next);
    try {
      localStorage.setItem(STORAGE_KEYS.productFormDetailsOpen, next ? "1" : "0");
    } catch {}
  };

  return (
    <div
      className="flex flex-col gap-7"
      onKeyDownCapture={entry.onKeyDownCapture}
      onBlurCapture={entry.onBlurCapture}
      onPasteCapture={entry.onPasteCapture}
    >
      <ProductKindPicker formData={formData} onInputChange={onInputChange} isAddonLocked={addons.length > 0} />

      <ProductBasicInfoFields
        formData={formData}
        onInputChange={onInputChange}
        t={t}
        lastUsedCategory={lastUsedCategory}
        onScanClick={() => setIsScannerOpen(true)}
        entry={entry}
        onOpenExisting={onOpenExisting}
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
        filledCount={entry.autofill.summary?.detailsFilled ?? 0}
        onNafdacPick={(option) => entry.pickOption(option, "nafdacNumber")}
        barcode={{
          onScanClick: () => setIsScannerOpen(true),
          onBarcodeCommit: (raw, lookupNow) => {
            lookup.schedule(lookup.applyBarcodeOrGs1(raw), "barcode", lookupNow);
          },
          onBarcodeTyped: (raw) => lookup.schedule(raw, "barcode"),
          onRetryLookup: () => void lookup.retry(),
          onOpenExisting,
          lookup: lookup.state,
        }}
      />

      <CameraScannerDialog
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={(barcode) => {
          const normalized = lookup.applyBarcodeOrGs1(barcode);
          setIsScannerOpen(false);
          toast.success("Barcode scanned successfully");
          lookup.schedule(normalized, "scan", true);
        }}
      />
    </div>
  );
}
