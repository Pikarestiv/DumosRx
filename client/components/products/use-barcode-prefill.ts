import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { BARCODE_LOOKUP_TIMEOUT_MS } from "@/lib/constants/barcode-lookup";
import { getAuthToken } from "@/lib/storage-keys";
import { parseGs1Barcode } from "@/lib/utils/gs1-parser";
import { detectIdentifier } from "@/lib/utils/detect-identifier";
import { lookupBarcodeMetadata, lookupLocalBarcodeMetadata } from "@/lib/utils/barcode-product-lookup";
import { apiClient } from "@/lib/api/client";
import type { AutofillCandidate } from "./product-autofill";
import type { useProductAutofill } from "./use-product-autofill";
import type { Product } from "./types";

export const BARCODE_LOOKUP_DEBOUNCE_MS = 300;

export type BarcodeLookupOrigin = "name" | "barcode" | "scan";
export type BarcodeLookupStatus = "looking" | "found" | "none" | "failed" | "owned";

export interface BarcodeLookupState {
  code: string;
  origin: BarcodeLookupOrigin;
  status: BarcodeLookupStatus;
  hit?: AutofillCandidate & { barcode: string };
}

interface Options {
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  isPharmacy: boolean;
  autofill: ReturnType<typeof useProductAutofill>;
  findBarcodeOwner: (code: string) => { id: string; name: string } | null;
}

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

async function lookupRemoteNafdac(code: string, isPharmacy: boolean, parentSignal: AbortSignal): Promise<AutofillCandidate | null> {
  if (!isPharmacy || isOffline() || !getAuthToken()) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BARCODE_LOOKUP_TIMEOUT_MS);
  const onParentAbort = () => controller.abort();
  parentSignal.addEventListener("abort", onParentAbort, { once: true });
  try {
    const res = await apiClient.lookupNafdacByBarcode(code, { signal: controller.signal }).catch(() => null);
    const match = res?.match;
    if (!match) return null;
    return {
      name: match.product_name,
      manufacturer: match.manufacturer_name || match.applicant_name || undefined,
      strength: match.strength ?? undefined,
      genericName: match.active_ingredients ?? undefined,
      dosageForm: match.dosage_form ?? undefined,
      nafdacNumber: match.registration_number,
      greenbookProductId: match.greenbook_product_id,
    };
  } finally {
    clearTimeout(timer);
    parentSignal.removeEventListener("abort", onParentAbort);
  }
}

export function useBarcodePrefill({ onInputChange, isPharmacy, autofill, findBarcodeOwner }: Options) {
  const [state, setState] = useState<BarcodeLookupState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);
  const scheduledRef = useRef("");
  const ownerRef = useRef(findBarcodeOwner);
  useEffect(() => {
    ownerRef.current = findBarcodeOwner;
  });

  const cancel = () => {
    clearTimeout(timerRef.current);
    abortRef.current?.abort();
    abortRef.current = null;
  };

  useEffect(() => cancel, []);

  const resolve = async (code: string, origin: BarcodeLookupOrigin) => {
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    let found: AutofillCandidate | null = await lookupLocalBarcodeMetadata(code);
    if (!found && !signal.aborted) found = await lookupRemoteNafdac(code, isPharmacy, signal);
    if (!found && !signal.aborted) found = await lookupBarcodeMetadata(code, signal);
    const hit = origin === "name" && !found?.name ? null : found;

    const source = origin === "name" ? autofill.formRef.current.name : autofill.formRef.current.barcode;
    if (signal.aborted || source.trim() !== code) return;
    if (ownerRef.current(code)) {
      setState({ code, origin, status: "owned" });
      return;
    }

    const status: BarcodeLookupStatus = hit ? "found" : isOffline() ? "failed" : "none";
    setState({ code, origin, status, hit: hit ? { ...hit, barcode: code } : undefined });
    if (hit && origin !== "name") autofill.fill({ ...hit, barcode: code }, { title: `Filled from barcode ${code}` });
    if (!hit && origin === "name") moveToBarcodeField(code);
  };

  const moveToBarcodeField = (code: string) => {
    const barcode = autofill.formRef.current.barcode.trim();
    if (barcode && barcode !== code) return;
    autofill.replace(barcode ? [["name", ""]] : [["barcode", code], ["name", ""]], {
      title: `No match for barcode ${code}`,
      details: ["moved to the Barcode field, type the name"],
    });
  };

  const schedule = (raw: string, origin: BarcodeLookupOrigin, immediate = false) => {
    const detected = detectIdentifier(raw);
    const key = detected?.type === "barcode" ? `${origin}:${detected.value}` : "";
    if (key && key === scheduledRef.current && !immediate) return;
    if (!key && scheduledRef.current && !scheduledRef.current.startsWith(`${origin}:`)) return;
    scheduledRef.current = key;
    cancel();
    if (detected?.type !== "barcode") {
      setState(null);
      return;
    }
    if (findBarcodeOwner(detected.value)) {
      setState({ code: detected.value, origin, status: "owned" });
      return;
    }
    setState({ code: detected.value, origin, status: "looking" });
    const run = () => void resolve(detected.value, origin);
    if (immediate) run();
    else timerRef.current = setTimeout(run, BARCODE_LOOKUP_DEBOUNCE_MS);
  };

  const applyBarcodeOrGs1 = (raw: string): string => {
    const gs1 = parseGs1Barcode(raw);
    const normalized = gs1?.ean13 ?? gs1?.gtin ?? raw;
    onInputChange("barcode", normalized);
    if (gs1 && (gs1.ean13 || gs1.gtin) && normalized !== raw.trim()) {
      const extras = [gs1.batchNumber ? `Lot ${gs1.batchNumber}` : null, gs1.expiryDate ? `Exp ${gs1.expiryDate}` : null].filter(Boolean);
      toast.info(extras.length > 0 ? `GS1 barcode parsed (${extras.join(", ")})` : "GS1 barcode parsed (GTIN extracted)");
    }
    return normalized;
  };

  return {
    state,
    schedule,
    retry: () => state && schedule(state.code, state.origin, true),
    applyBarcodeOrGs1,
  };
}
