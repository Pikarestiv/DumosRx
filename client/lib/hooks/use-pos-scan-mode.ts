import { useCallback, useEffect, useRef, useState } from "react";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { usePOSCartStore } from "@/lib/hooks/use-pos-cart-store";
import { createCameraDedupe } from "@/lib/pos/camera-dedupe";
import { playScanFeedback, type ScanFeedbackKind } from "@/lib/pos/scan-feedback";
import {
  diffScanAdd,
  resolveScan,
  undoScanAdd,
  type ScanCartChange,
  type ScanResolution,
  type ScanSource,
} from "@/lib/pos/scan-pipeline";
import type { POSProduct } from "@/lib/types/product";

export const SCAN_TOAST_MS = 3500;
export const SCAN_FLASH_MS = 700;
export const SCAN_LOG_LIMIT = 10;

export type ScanOutcome =
  | Exclude<ScanResolution, { kind: "match" }>
  | { kind: "added"; code: string; product: POSProduct; change: ScanCartChange }
  | { kind: "not_added"; code: string; product: POSProduct }
  | { kind: "ignored_duplicate" };

export interface ScanToastState {
  id: number;
  outcome: Exclude<ScanOutcome, { kind: "empty" | "ignored_duplicate" | "not_added" | "multiple_matches" }>;
}

export interface ScanLogEntry {
  id: number;
  at: Date;
  outcome: Exclude<ScanOutcome, { kind: "empty" | "ignored_duplicate" }>;
}

interface Params {
  products: POSProduct[];
  canSellWithoutStock: boolean;
  handleAddToCart: (product: POSProduct, options?: { quiet?: boolean }) => boolean;
  onMultipleMatches: (matches: POSProduct[], code: string) => void;
}

function feedbackFor(outcome: ScanOutcome): ScanFeedbackKind | null {
  switch (outcome.kind) {
    case "added":
      return "success";
    case "unknown":
    case "out_of_stock":
    case "insufficient_stock":
    case "addon_only":
      return "error";
    case "empty":
    case "multiple_matches":
    case "not_added":
    case "ignored_duplicate":
      return null;
  }
}

function useScanSoundPreference() {
  const hydrated = useHydrated();
  const [chosen, setChosen] = useState<boolean | null>(null);
  let stored = true;
  if (hydrated && chosen === null) {
    try {
      stored = localStorage.getItem(STORAGE_KEYS.scanModeSound) !== "off";
    } catch {}
  }
  const soundOn = chosen ?? stored;
  const setSoundOn = (value: boolean) => {
    setChosen(value);
    try {
      localStorage.setItem(STORAGE_KEYS.scanModeSound, value ? "on" : "off");
    } catch {}
  };
  return { soundOn, setSoundOn };
}

export function usePOSScanMode({ products, canSellWithoutStock, handleAddToCart, onMultipleMatches }: Params) {
  const { soundOn, setSoundOn } = useScanSoundPreference();
  const [toast, setToast] = useState<ScanToastState | null>(null);
  const [flash, setFlash] = useState<ScanFeedbackKind | null>(null);
  const dedupeRef = useRef(createCameraDedupe());
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const toastId = useRef(0);
  const [log, setLog] = useState<ScanLogEntry[]>([]);
  const logId = useRef(0);

  useEffect(
    () => () => {
      clearTimeout(toastTimer.current);
      clearTimeout(flashTimer.current);
    },
    [],
  );

  const dismissToast = useCallback(() => {
    clearTimeout(toastTimer.current);
    setToast(null);
  }, []);

  const present = useCallback(
    (outcome: ScanOutcome) => {
      const kind = feedbackFor(outcome);
      if (!kind) return;
      playScanFeedback(kind, { sound: soundOn });
      clearTimeout(flashTimer.current);
      setFlash(kind);
      flashTimer.current = setTimeout(() => setFlash(null), SCAN_FLASH_MS);
      clearTimeout(toastTimer.current);
      toastId.current += 1;
      setToast({ id: toastId.current, outcome: outcome as ScanToastState["outcome"] });
      toastTimer.current = setTimeout(() => setToast(null), SCAN_TOAST_MS);
    },
    [soundOn],
  );

  const handleScannedCode = useCallback(
    (code: string, source: ScanSource): ScanOutcome => {
      if (source === "camera" && !dedupeRef.current.accept(code.trim())) {
        return { kind: "ignored_duplicate" };
      }
      const before = usePOSCartStore.getState().cart;
      const resolution = resolveScan(code, products, before, canSellWithoutStock);
      let outcome: ScanOutcome;
      if (resolution.kind === "match") {
        handleAddToCart(resolution.product, { quiet: true });
        const change = diffScanAdd(before, usePOSCartStore.getState().cart);
        outcome = change
          ? { kind: "added", code: resolution.code, product: resolution.product, change }
          : { kind: "not_added", code: resolution.code, product: resolution.product };
      } else {
        outcome = resolution;
      }
      if (outcome.kind === "multiple_matches") onMultipleMatches(outcome.matches, outcome.code);
      if (outcome.kind !== "empty") {
        logId.current += 1;
        const entry: ScanLogEntry = { id: logId.current, at: new Date(), outcome };
        setLog((prev) => [entry, ...prev].slice(0, SCAN_LOG_LIMIT));
      }
      present(outcome);
      return outcome;
    },
    [products, canSellWithoutStock, handleAddToCart, onMultipleMatches, present],
  );

  const undo = useCallback(() => {
    if (toast?.outcome.kind !== "added") return;
    const { change } = toast.outcome;
    usePOSCartStore.getState().setCart((prev) => undoScanAdd(prev, change));
    dismissToast();
  }, [toast, dismissToast]);

  return { handleScannedCode, toast, flash, undo, dismissToast, soundOn, setSoundOn, log };
}
