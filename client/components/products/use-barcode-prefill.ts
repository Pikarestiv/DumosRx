import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { BARCODE_LOOKUP_TIMEOUT_MS } from "@/lib/constants/barcode-lookup";
import { getAuthToken } from "@/lib/storage-keys";
import { parseGs1Barcode } from "@/lib/utils/gs1-parser";
import {
  lookupBarcodeMetadata,
  lookupLocalBarcodeMetadata,
} from "@/lib/utils/barcode-product-lookup";
import { apiClient } from "@/lib/api/client";
import type { Product } from "./types";

interface Options {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  isPharmacy: boolean;
  storeType: string | undefined;
  onAdditionalFieldsFilled: () => void;
}

interface ResolvedBarcodeHit {
  name?: string;
  category?: string;
  manufacturer?: string;
  strength?: string;
  genericName?: string;
  dosageForm?: string;
  nafdacNumber?: string;
  greenbookProductId?: number;
}

export function useBarcodePrefill({
  formData,
  onInputChange,
  isPharmacy,
  storeType,
  onAdditionalFieldsFilled,
}: Options) {
  const [isLookingUpBarcode, setIsLookingUpBarcode] = useState(false);
  const [filledName, setFilledName] = useState<{ code: string; name: string } | null>(null);
  const formDataRef = useRef(formData);
  const lookupSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    formDataRef.current = formData;
  }, [formData]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const applyBarcodeOrGs1 = (raw: string): string => {
    const gs1 = parseGs1Barcode(raw);
    const normalized = gs1?.ean13 ?? gs1?.gtin ?? raw;
    if (normalized.trim() !== formDataRef.current.barcode.trim()) {
      lookupSeqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      setIsLookingUpBarcode(false);
    }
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

  const lookupRemoteNafdacWithTimeout = async (
    code: string,
    parentSignal: AbortSignal,
  ): Promise<ResolvedBarcodeHit | null> => {
    const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
    if (!isPharmacy || !isOnline || !getAuthToken()) return null;

    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(), BARCODE_LOOKUP_TIMEOUT_MS);
    const onParentAbort = () => timeoutController.abort();
    parentSignal.addEventListener("abort", onParentAbort, { once: true });

    try {
      const nafdacRes = await apiClient
        .lookupNafdacByBarcode(code, { signal: timeoutController.signal })
        .catch(() => null);
      const nafdacMatch = nafdacRes?.match ?? null;
      if (!nafdacMatch) return null;
      return {
        name: nafdacMatch.product_name,
        manufacturer: nafdacMatch.manufacturer_name || nafdacMatch.applicant_name || undefined,
        strength: nafdacMatch.strength ?? undefined,
        genericName: nafdacMatch.active_ingredients ?? undefined,
        dosageForm: nafdacMatch.dosage_form ?? undefined,
        nafdacNumber: nafdacMatch.registration_number,
        greenbookProductId: nafdacMatch.greenbook_product_id,
      };
    } finally {
      clearTimeout(timer);
      parentSignal.removeEventListener("abort", onParentAbort);
    }
  };

  const runOptionalPrefill = async (rawCode: string, manual: boolean) => {
    const code = rawCode.trim();
    if (!code) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++lookupSeqRef.current;
    setIsLookingUpBarcode(true);

    try {
      let hit: ResolvedBarcodeHit | null = await lookupLocalBarcodeMetadata(code);
      if (!hit && !controller.signal.aborted) {
        hit = await lookupRemoteNafdacWithTimeout(code, controller.signal);
      }
      if (!hit && !controller.signal.aborted) {
        hit = await lookupBarcodeMetadata(code, controller.signal);
      }

      if (
        controller.signal.aborted ||
        seq !== lookupSeqRef.current ||
        formDataRef.current.barcode.trim() !== code
      ) {
        return;
      }

      if (!hit) {
        if (manual) {
          toast.info("No catalog match found for this barcode. Enter product details manually.");
        }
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
      if (isPharmacy && !latest.nafdacNumber?.trim() && hit.nafdacNumber) {
        onInputChange("nafdacNumber", hit.nafdacNumber);
        if (hit.greenbookProductId) {
          onInputChange("greenbookProductId", hit.greenbookProductId);
        }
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
      if (seq === lookupSeqRef.current) {
        setIsLookingUpBarcode(false);
      }
    }
  };

  return {
    applyBarcodeOrGs1,
    runOptionalPrefill,
    isLookingUpBarcode,
    filledFromBarcode:
      filledName && filledName.name === formData.name ? filledName.code : undefined,
    hasName: () => Boolean(formDataRef.current.name?.trim()),
  };
}
