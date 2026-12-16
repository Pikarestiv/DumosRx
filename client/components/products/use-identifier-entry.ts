import { useMemo, useRef, useState } from "react";
import type React from "react";
import type { SelectedProduct } from "@/components/ui/product-combobox";
import { useProductList } from "@/lib/hooks/use-product-list";
import { SCAN_BURST_MAX_KEY_GAP_MS, useScanBurst } from "@/lib/hooks/use-scan-burst";
import { parseGs1Barcode } from "@/lib/utils/gs1-parser";
import { detectIdentifier } from "@/lib/utils/detect-identifier";
import type { AutofillField } from "./product-autofill";
import { useBarcodePrefill } from "./use-barcode-prefill";
import { useProductAutofill } from "./use-product-autofill";
import type { Product } from "./types";

type OnInputChange = (field: keyof Product, value: string | number | boolean | null) => void;

const SCAN_RESTORABLE = new Set<string>([
  "genericName", "strength", "dosageForm", "manufacturer", "location", "variantGroup", "nafdacNumber",
  "category", "baseUnit", "bulkUnit", "sellingPrice", "reorderLevel", "unitsPerBulk", "defaultCostPrice",
]);

interface PreScan {
  field: keyof Product;
  at: number;
  value: Product[keyof Product];
}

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
  const [scanConflict, setScanConflict] = useState<{ code: string; barcode: string } | null>(null);
  const scan = useScanBurst();
  const preScanRef = useRef<PreScan | null>(null);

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
    setScanConflict(null);
    lookup.schedule(value, "name");
  };

  const clearName = () => {
    if (autofill.summary) autofill.undo();
    setExisting(null);
    onInputChange("name", "");
  };

  const notePreScan = (target: HTMLInputElement, key: string, at: number) => {
    if (key.length !== 1 || !SCAN_RESTORABLE.has(target.id)) return;
    const field = target.id as keyof Product;
    const prev = preScanRef.current;
    if (prev && prev.field === field && at - prev.at <= SCAN_BURST_MAX_KEY_GAP_MS) prev.at = at;
    else preScanRef.current = { field, at, value: autofill.formRef.current[field] };
  };

  const restorePreScan = (target: HTMLInputElement) => {
    const snapshot = preScanRef.current;
    preScanRef.current = null;
    if (snapshot?.field === target.id) onInputChange(snapshot.field, snapshot.value as string | number | boolean | null);
  };

  const handleScan = (target: HTMLInputElement, code: string) => {
    setScanConflict(null);
    const gs1 = parseGs1Barcode(code);
    const normalized = gs1?.ean13 ?? gs1?.gtin ?? code;
    if (target.id === "name") {
      if (normalized !== code) onInputChange("name", normalized);
      lookup.schedule(normalized, "name", true);
      lookup.commitName(normalized);
      return;
    }
    if (target.id === "barcode") {
      lookup.schedule(lookup.applyBarcodeOrGs1(target.value), "barcode", true);
      return;
    }
    restorePreScan(target);
    const barcode = autofill.formRef.current.barcode.trim();
    if (barcode && barcode !== normalized) {
      setScanConflict({ code: normalized, barcode });
      return;
    }
    lookup.schedule(lookup.applyBarcodeOrGs1(code), "scan", true);
  };

  const onKeyDownCapture = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.target instanceof HTMLInputElement) notePreScan(e.target, e.key, e.timeStamp);
    const code = scan.onKey(e, e.timeStamp);
    if (!code) {
      const plainEnter = e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
      if (plainEnter && e.target instanceof HTMLInputElement && e.target.id === "name") lookup.commitName(e.target.value);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (e.target instanceof HTMLInputElement) handleScan(e.target, code);
  };

  const onBlurCapture = (e: React.FocusEvent<HTMLElement>) => {
    if (e.target instanceof HTMLInputElement && e.target.id === "name") lookup.commitName(e.target.value);
  };

  const onPasteCapture = (e: React.ClipboardEvent<HTMLElement>) => {
    const target = e.target;
    if (!(target instanceof HTMLInputElement) || target.id !== "name") return;
    const { value, selectionStart, selectionEnd } = target;
    const pasted = e.clipboardData.getData("text");
    lookup.commitName(value.slice(0, selectionStart ?? value.length) + pasted + value.slice(selectionEnd ?? value.length));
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
  const nameOptions = useMemo<SelectedProduct[] | undefined>(() => {
    const hit = nameSideState?.origin === "name" && nameSideState.status === "found" ? nameSideState.hit : undefined;
    if (!nameSideState || !hit?.name) return undefined;
    return [
      {
        name: hit.name,
        source: "global",
        generic_name: hit.genericName,
        manufacturer: hit.manufacturer,
        strength: hit.strength,
        dosageForm: hit.dosageForm,
        category: hit.category,
        nafdacNumber: hit.nafdacNumber,
        greenbookProductId: hit.greenbookProductId ?? undefined,
        barcode: nameSideState.code,
      },
    ];
  }, [nameSideState]);

  return {
    autofill,
    lookup,
    existing,
    scanConflict,
    barcodeOwner,
    nameSideState,
    nameOptions,
    pickOption,
    onNameTyped,
    clearName,
    onKeyDownCapture,
    onBlurCapture,
    onPasteCapture,
  };
}
