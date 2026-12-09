import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { useStore } from "@/lib/context/store-context";
import { CameraScannerDialog } from "@/components/pos/camera-scanner-dialog";
import { parseGs1Barcode } from "@/lib/utils/gs1-parser";
import { lookupBarcodeMetadata } from "@/lib/utils/barcode-product-lookup";
import type { EditableAddonRow } from "./add-product-form-state";
import type { Product } from "./types";
import { ProductBasicInfoFields } from "./product-basic-info-fields";
import { ProductAdditionalDetailsFields } from "./product-additional-details-fields";
import { ProductPackagingFields } from "./product-packaging-fields";
import { MenuItemAddonFields } from "./product-menu-item-fields";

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
  addons,
  onAddonsChange,
}: ProductFormFieldsProps) {
  const { storeType } = useStore();
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(readDetailsOpen);
  const [isLookingUpBarcode, setIsLookingUpBarcode] = useState(false);
  const formDataRef = useRef(formData);
  useEffect(() => {
    formDataRef.current = formData;
  }, [formData]);

  const toggleDetails = () => {
    const next = !isDetailsOpen;
    setIsDetailsOpen(next);
    try {
      localStorage.setItem(STORAGE_KEYS.productFormDetailsOpen, next ? "1" : "0");
    } catch {}
  };

  const applyBarcodeOrGs1 = (raw: string): string => {
    const gs1 = parseGs1Barcode(raw);
    const normalized = gs1?.ean13 ?? gs1?.gtin ?? raw;
    onInputChange("barcode", normalized);
    if (gs1 && (gs1.ean13 || gs1.gtin) && normalized !== raw.trim()) {
      const extras = [
        gs1.batchNumber ? `Lot ${gs1.batchNumber}` : null,
        gs1.expiryDate ? `Exp ${gs1.expiryDate}` : null,
      ].filter(Boolean);
      toast.info(
        extras.length > 0
          ? `GS1 barcode parsed (${extras.join(", ")})`
          : "GS1 barcode parsed (GTIN extracted)",
      );
    }
    return normalized;
  };

  const runOptionalPrefill = async (rawCode: string, manual: boolean) => {
    const code = rawCode.trim();
    if (!code || isLookingUpBarcode) return;
    setIsLookingUpBarcode(true);
    try {
      const hit = await lookupBarcodeMetadata(code);
      if (!hit) {
        if (manual) {
          toast.info(
            "No catalog match found for this barcode. Enter product details manually.",
          );
        }
        return;
      }

      const latest = formDataRef.current;
      const filledLabels: string[] = [];
      let touchedAdditional = false;

      if (!latest.name?.trim() && hit.name) {
        onInputChange("name", hit.name);
        filledLabels.push("name");
      }
      if (!latest.category?.trim() && hit.category) {
        onInputChange("category", hit.category);
        filledLabels.push("category");
      }
      if (!latest.manufacturer?.trim() && hit.manufacturer) {
        onInputChange("manufacturer", hit.manufacturer);
        filledLabels.push("manufacturer");
        if (storeType !== "restaurant") touchedAdditional = true;
      }
      if (!latest.strength?.trim() && hit.strength) {
        onInputChange("strength", hit.strength);
        filledLabels.push("size/strength");
        touchedAdditional = true;
      }
      if (isPharmacy && !latest.genericName?.trim() && hit.genericName) {
        onInputChange("genericName", hit.genericName);
        filledLabels.push("generic name");
        touchedAdditional = true;
      }
      if (isPharmacy && !latest.dosageForm?.trim() && hit.dosageForm) {
        onInputChange("dosageForm", hit.dosageForm);
        filledLabels.push("dosage form");
        touchedAdditional = true;
      }

      if (touchedAdditional && !isDetailsOpen) {
        setIsDetailsOpen(true);
      }

      if (filledLabels.length > 0) {
        toast.success(`Prefilled ${filledLabels.join(", ")} from barcode`);
      } else if (manual) {
        toast.info(
          "Product found, all matching fields already have values.",
        );
      }
    } finally {
      setIsLookingUpBarcode(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <ProductBasicInfoFields
        formData={formData}
        onInputChange={onInputChange}
        isPharmacy={isPharmacy}
        t={t}
        lastUsedCategory={lastUsedCategory}
        onScanClick={() => setIsScannerOpen(true)}
        onBarcodeCommit={applyBarcodeOrGs1}
        onBarcodeLookupClick={() => {
          void runOptionalPrefill(formData.barcode, true);
        }}
        isLookingUpBarcode={isLookingUpBarcode}
      />

      <MenuItemAddonFields
        formData={formData}
        onInputChange={onInputChange}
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
      />

      {formData.trackStock !== false && (
        <ProductPackagingFields formData={formData} onInputChange={onInputChange} />
      )}

      <CameraScannerDialog
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={(barcode) => {
          const normalized = applyBarcodeOrGs1(barcode);
          setIsScannerOpen(false);
          toast.success("Barcode scanned successfully");
          if (!formDataRef.current.name?.trim()) {
            void runOptionalPrefill(normalized, false);
          }
        }}
      />
    </div>
  );
}
