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

interface Scheduled {
  code: string;
  origin: BarcodeLookupOrigin;
}

const sameField = (a: BarcodeLookupOrigin, b: BarcodeLookupOrigin) => (a === "name") === (b === "name");

export function useBarcodePrefill({ onInputChange, isPharmacy, autofill, findBarcodeOwner }: Options) {
  const [state, setStateValue] = useState<BarcodeLookupState | null>(null);
  const stateRef = useRef<BarcodeLookupState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingRef = useRef<(() => void) | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scheduledRef = useRef<Scheduled | null>(null);
  const committedRef = useRef("");
  const ownerRef = useRef(findBarcodeOwner);
  useEffect(() => {
    ownerRef.current = findBarcodeOwner;
  });

  const setState = (next: BarcodeLookupState | null) => {
    stateRef.current = next;
    setStateValue(next);
  };

  const cancel = () => {
    clearTimeout(timerRef.current);
    pendingRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
  };

  useEffect(() => cancel, []);

  const findCandidate = async (code: string, signal: AbortSignal) => {
    let found: AutofillCandidate | null = await lookupLocalBarcodeMetadata(code);
    if (!found && !signal.aborted) found = await lookupRemoteNafdac(code, isPharmacy, signal);
    if (!found && !signal.aborted) found = await lookupBarcodeMetadata(code, signal);
    return found;
  };

  const resolve = async (entry: Scheduled) => {
    const { code } = entry;
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    const found = await findCandidate(code, signal).catch(() => undefined);
    const { origin } = entry;
    const hit = origin === "name" && !found?.name ? null : found;

    const source = origin === "name" ? autofill.formRef.current.name : autofill.formRef.current.barcode;
    if (signal.aborted || source.trim() !== code) return;
    if (ownerRef.current(code)) {
      setState({ code, origin, status: "owned" });
      return;
    }

    const status: BarcodeLookupStatus = hit ? "found" : found === undefined || isOffline() ? "failed" : "none";
    setState({ code, origin, status, hit: hit ? { ...hit, barcode: code } : undefined });
    if (hit && origin !== "name") autofill.fill({ ...hit, barcode: code }, { title: `Filled from barcode ${code}` });
    if (!hit && origin === "name" && committedRef.current === code) moveToBarcodeField(code);
  };

  const moveToBarcodeField = (code: string) => {
    committedRef.current = "";
    const barcode = autofill.formRef.current.barcode.trim();
    if (barcode && barcode !== code) return;
    autofill.replace(barcode ? [["name", ""]] : [["barcode", code], ["name", ""]], {
      title: `No match for barcode ${code}`,
      details: ["moved to the Barcode field, type the name"],
    });
  };

  const commitName = (raw: string) => {
    const detected = detectIdentifier(raw);
    if (detected?.type !== "barcode") return;
    committedRef.current = detected.value;
    const settled = stateRef.current;
    const unmatched = settled?.status === "none" || settled?.status === "failed";
    if (settled?.origin === "name" && settled.code === detected.value && unmatched) moveToBarcodeField(detected.value);
  };

  const schedule = (raw: string, origin: BarcodeLookupOrigin, immediate = false, force = false) => {
    const detected = detectIdentifier(raw);
    const code = detected?.type === "barcode" ? detected.value : "";
    const prev = scheduledRef.current;
    if (!code && prev && prev.origin !== origin) return;
    if (code && prev?.code === code && sameField(prev.origin, origin) && !force) {
      if (origin === "scan" && prev.origin !== "scan") {
        prev.origin = "scan";
        const current = stateRef.current;
        if (current?.code === code) setState({ ...current, origin: "scan" });
      }
      const pending = pendingRef.current;
      if (immediate && pending) {
        clearTimeout(timerRef.current);
        pending();
      }
      return;
    }
    cancel();
    if (!code) {
      scheduledRef.current = null;
      setState(null);
      return;
    }
    const entry: Scheduled = { code, origin };
    scheduledRef.current = entry;
    if (findBarcodeOwner(code)) {
      setState({ code, origin: entry.origin, status: "owned" });
      return;
    }
    setState({ code, origin: entry.origin, status: "looking" });
    const run = () => {
      pendingRef.current = null;
      void resolve(entry);
    };
    if (immediate) run();
    else {
      pendingRef.current = run;
      timerRef.current = setTimeout(run, BARCODE_LOOKUP_DEBOUNCE_MS);
    }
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
    commitName,
    retry: () => state && schedule(state.code, state.origin, true, true),
    applyBarcodeOrGs1,
  };
}
