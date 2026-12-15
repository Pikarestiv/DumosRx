import { useState } from "react";
import type React from "react";
import type { SelectedProduct } from "@/components/ui/product-combobox";
import { useProductList } from "@/lib/hooks/use-product-list";
import { useScanBurst } from "@/lib/hooks/use-scan-burst";
import { parseGs1Barcode } from "@/lib/utils/gs1-parser";
import { detectIdentifier } from "@/lib/utils/detect-identifier";
import type { AutofillField } from "./product-autofill";
import { useBarcodePrefill } from "./use-barcode-prefill";
import { useProductAutofill } from "./use-product-autofill";
import type { Product } from "./types";

type OnInputChange = (field: keyof Product, value: string | number | boolean | null) => void;

const SCAN_STRIPPABLE_TEXT = new Set<keyof Product>(["genericName", "strength", "dosageForm", "manufacturer", "location", "variantGroup", "nafdacNumber"]);
const SCAN_STRIPPABLE_NUMBER = new Set<keyof Product>(["sellingPrice", "reorderLevel", "unitsPerBulk"]);

function pickTitle(option: SelectedProduct) {
  if (option.barcode) return { title: `Filled from barcode ${option.barcode}`, details: [] };
  if (option.greenbookProductId) {
    return {
      title: `Filled from NAFDAC Greenbook: ${option.nafdacNumber}`,
      details: [option.dosageForm, option.manufacturer].filter((v): v is string => Boolean(v)),
    };
  }
  return { title: `Filled from suggestion ${option.name}`, details: [] };
}

export function useIdentifierEntry(formData: Product, onInputChange: OnInputChange, isPharmacy: boolean) {
  const { data: products = [] } = useProductList();
  const autofill = useProductAutofill(formData, onInputChange, isPharmacy);
  const [existing, setExisting] = useState<{ id: string; name: string } | null>(null);
  const scan = useScanBurst();

  const findBarcodeOwner = (code: string) =>
    products.find((p) => p.id !== formData.id && (p.barcode ?? "").trim() === code) ?? null;
  const lookup = useBarcodePrefill({ onInputChange, isPharmacy, autofill, findBarcodeOwner });

  const pickOption = (option: SelectedProduct, queryField: AutofillField) => {
    if (option.source === "local") {
      if (option.localId && option.localId !== formData.id) setExisting({ id: option.localId, name: option.name });
      return;
    }
    setExisting(null);
    autofill.fill(
      {
        name: option.name,
        genericName: option.generic_name,
        strength: option.strength,
        dosageForm: option.dosageForm,
        manufacturer: option.manufacturer,
        category: option.category,
        nafdacNumber: option.nafdacNumber,
        greenbookProductId: option.greenbookProductId,
        barcode: option.barcode,
      },
      { ...pickTitle(option), queryField },
    );
  };

  const onNameTyped = (value: string) => {
    setExisting(null);
    lookup.schedule(value, "name");
  };

  const clearName = () => {
    if (autofill.summary) autofill.undo();
    setExisting(null);
    onInputChange("name", "");
  };

  const handleScan = (target: HTMLInputElement, code: string) => {
    const gs1 = parseGs1Barcode(code);
    const normalized = gs1?.ean13 ?? gs1?.gtin ?? code;
    if (target.id === "name") {
      if (normalized !== code) onInputChange("name", normalized);
      lookup.schedule(normalized, "name", true);
      return;
    }
    if (target.id === "barcode") {
      lookup.schedule(lookup.applyBarcodeOrGs1(target.value), "barcode", true);
      return;
    }
    const barcode = autofill.formRef.current.barcode.trim();
    if (barcode && barcode !== normalized) return;
    const field = target.id as keyof Product;
    const rest = target.value.endsWith(code) ? target.value.slice(0, -code.length) : null;
    if (rest !== null && SCAN_STRIPPABLE_TEXT.has(field)) onInputChange(field, rest);
    if (rest !== null && SCAN_STRIPPABLE_NUMBER.has(field)) onInputChange(field, Number(rest) || 0);
    lookup.schedule(lookup.applyBarcodeOrGs1(code), "scan", true);
  };

  const onKeyDownCapture = (e: React.KeyboardEvent<HTMLElement>) => {
    const code = scan.onKey(e, e.timeStamp);
    if (!code) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.target instanceof HTMLInputElement) handleScan(e.target, code);
  };

  const state = lookup.state;
  const nameSideState =
    state &&
    state.origin !== "barcode" &&
    state.code === (state.origin === "name" ? formData.name : formData.barcode).trim()
      ? state
      : null;
  const nameCode = detectIdentifier(formData.name);
  const barcodeOwner =
    (nameCode?.type === "barcode" ? findBarcodeOwner(nameCode.value) : null) ??
    (nameSideState?.origin === "scan" ? findBarcodeOwner(formData.barcode.trim()) : null);
  const nameOptions: SelectedProduct[] | undefined =
    nameSideState?.origin === "name" && nameSideState.status === "found" && nameSideState.hit?.name
      ? [
          {
            name: nameSideState.hit.name,
            source: "global",
            generic_name: nameSideState.hit.genericName,
            manufacturer: nameSideState.hit.manufacturer,
            strength: nameSideState.hit.strength,
            dosageForm: nameSideState.hit.dosageForm,
            category: nameSideState.hit.category,
            nafdacNumber: nameSideState.hit.nafdacNumber,
            greenbookProductId: nameSideState.hit.greenbookProductId ?? undefined,
            barcode: nameSideState.code,
          },
        ]
      : undefined;

  return {
    autofill,
    lookup,
    existing,
    barcodeOwner,
    nameSideState,
    nameOptions,
    pickOption,
    onNameTyped,
    clearName,
    onKeyDownCapture,
  };
}
