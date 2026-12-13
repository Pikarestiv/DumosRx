import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { parseGs1Barcode } from "@/lib/utils/gs1-parser";
import { lookupBarcodeMetadata } from "@/lib/utils/barcode-product-lookup";
import { apiClient } from "@/lib/api/client";
import type { Product } from "./types";

interface Options {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  isPharmacy: boolean;
  storeType: string | undefined;
  onAdditionalFieldsFilled: () => void;
}

export function useBarcodePrefill({ formData, onInputChange, isPharmacy, storeType, onAdditionalFieldsFilled }: Options) {
  const [isLookingUpBarcode, setIsLookingUpBarcode] = useState(false);
  const [filledName, setFilledName] = useState<{ code: string; name: string } | null>(null);
  const formDataRef = useRef(formData);
  useEffect(() => {
    formDataRef.current = formData;
  }, [formData]);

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
        extras.length > 0 ? `GS1 barcode parsed (${extras.join(", ")})` : "GS1 barcode parsed (GTIN extracted)",
      );
    }
    return normalized;
  };

  const runOptionalPrefill = async (rawCode: string, manual: boolean) => {
    const code = rawCode.trim();
    if (!code || isLookingUpBarcode) return;
    setIsLookingUpBarcode(true);
    try {
      const nafdacRes = isPharmacy
        ? await apiClient.lookupNafdacByBarcode(code).catch(() => null)
        : null;
      const nafdacMatch = nafdacRes?.match ?? null;
      const hit = nafdacMatch
        ? {
            name: nafdacMatch.product_name,
            category: undefined,
            manufacturer: nafdacMatch.manufacturer_name || nafdacMatch.applicant_name || undefined,
            strength: nafdacMatch.strength ?? undefined,
            genericName: nafdacMatch.active_ingredients ?? undefined,
            dosageForm: nafdacMatch.dosage_form ?? undefined,
            nafdacNumber: nafdacMatch.registration_number,
          }
        : await lookupBarcodeMetadata(code);
      if (!hit) {
        if (manual) toast.info("No catalog match found for this barcode. Enter product details manually.");
        return;
      }

      const latest = formDataRef.current;
      const filledLabels: string[] = [];
      let touchedAdditional = false;

      if (!latest.name?.trim() && hit.name) {
        onInputChange("name", hit.name);
        setFilledName({ code, name: hit.name });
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
      if (isPharmacy && !latest.nafdacNumber?.trim() && "nafdacNumber" in hit && hit.nafdacNumber) {
        onInputChange("nafdacNumber", hit.nafdacNumber);
        filledLabels.push("NAFDAC no.");
        touchedAdditional = true;
      }

      if (touchedAdditional) onAdditionalFieldsFilled();

      if (filledLabels.length > 0) {
        toast.success(`Prefilled ${filledLabels.join(", ")} from barcode`);
      } else if (manual) {
        toast.info("Product found, all matching fields already have values.");
      }
    } finally {
      setIsLookingUpBarcode(false);
    }
  };

  return {
    applyBarcodeOrGs1,
    runOptionalPrefill,
    isLookingUpBarcode,
    filledFromBarcode: filledName && filledName.name === formData.name ? filledName.code : undefined,
    hasName: () => Boolean(formDataRef.current.name?.trim()),
  };
}
