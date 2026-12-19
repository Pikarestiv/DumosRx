import { useCallback, useEffect, useRef, useState } from "react";
import { usePOSCartStore } from "@/lib/hooks/use-pos-cart-store";
import { useScanSoundPreference } from "@/lib/hooks/use-scan-sound-preference";
import { useHidScannerStore } from "@/lib/hooks/use-hid-scanner-seen";
import { createCameraDedupe } from "@/lib/pos/camera-dedupe";
import { playScanFeedback, type ScanFeedbackKind } from "@/lib/pos/scan-feedback";
import { linkBarcodeToProduct } from "@/lib/pos/link-scanned-barcode";
import {
  diffScanAdd,
  resolveProductForCart,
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

export type ScanSheet =
  | { kind: "unknown"; code: string }
  | { kind: "link"; code: string }
  | { kind: "matches"; code: string; matches: POSProduct[] };

interface Params {
  products: POSProduct[];
  canSellWithoutStock: boolean;
  handleAddToCart: (product: POSProduct, options?: { quiet?: boolean }) => boolean;
  blockOnUnknown: boolean;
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

export function usePOSScanMode({ products, canSellWithoutStock, handleAddToCart, blockOnUnknown }: Params) {
  const { soundOn, setSoundOn } = useScanSoundPreference();
  const [toast, setToast] = useState<ScanToastState | null>(null);
  const [flash, setFlash] = useState<ScanFeedbackKind | null>(null);
  const [log, setLog] = useState<ScanLogEntry[]>([]);
  const [sheet, setSheet] = useState<ScanSheet | null>(null);
  const dedupeRef = useRef(createCameraDedupe());
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const eventId = useRef(0);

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

  const report = useCallback(
    (outcome: ScanOutcome) => {
      if (outcome.kind === "empty" || outcome.kind === "ignored_duplicate") return;
      eventId.current += 1;
      const id = eventId.current;
      setLog((prev) => [{ id, at: new Date(), outcome }, ...prev].slice(0, SCAN_LOG_LIMIT));
      const kind = feedbackFor(outcome);
      if (!kind) return;
      playScanFeedback(kind, { sound: soundOn });
      clearTimeout(flashTimer.current);
      setFlash(kind);
      flashTimer.current = setTimeout(() => setFlash(null), SCAN_FLASH_MS);
      clearTimeout(toastTimer.current);
      setToast({ id, outcome: outcome as ScanToastState["outcome"] });
      toastTimer.current = setTimeout(() => setToast(null), SCAN_TOAST_MS);
    },
    [soundOn],
  );

  const addResolved = useCallback(
    (resolution: ScanResolution): ScanOutcome => {
      if (resolution.kind !== "match") return resolution;
      const before = usePOSCartStore.getState().cart;
      handleAddToCart(resolution.product, { quiet: true });
      const change = diffScanAdd(before, usePOSCartStore.getState().cart);
      return change
        ? { kind: "added", code: resolution.code, product: resolution.product, change }
        : { kind: "not_added", code: resolution.code, product: resolution.product };
    },
    [handleAddToCart],
  );

  const handleScannedCode = useCallback(
    (code: string, source: ScanSource): ScanOutcome => {
      if (source === "hid") useHidScannerStore.getState().markSeen();
      if (source === "camera" && !dedupeRef.current.accept(code.trim())) {
        return { kind: "ignored_duplicate" };
      }
      const outcome = addResolved(resolveScan(code, products, usePOSCartStore.getState().cart, canSellWithoutStock));
      if (outcome.kind === "multiple_matches") setSheet({ kind: "matches", code: outcome.code, matches: outcome.matches });
      if (outcome.kind === "unknown" && blockOnUnknown) setSheet({ kind: "unknown", code: outcome.code });
      report(outcome);
      return outcome;
    },
    [products, canSellWithoutStock, blockOnUnknown, addResolved, report],
  );

  const addPicked = useCallback(
    (product: POSProduct, code: string): ScanOutcome => {
      setSheet(null);
      const cart = usePOSCartStore.getState().cart;
      const outcome = addResolved(resolveProductForCart(product, code, cart, canSellWithoutStock));
      report(outcome);
      return outcome;
    },
    [canSellWithoutStock, addResolved, report],
  );

  const linkAndAdd = useCallback(
    async (product: POSProduct, code: string): Promise<ScanOutcome> => {
      await linkBarcodeToProduct(product.id, code);
      return addPicked({ ...product, barcode: code.trim() }, code.trim());
    },
    [addPicked],
  );

  const undo = useCallback(() => {
    if (toast?.outcome.kind !== "added") return;
    const { change } = toast.outcome;
    usePOSCartStore.getState().setCart((prev) => undoScanAdd(prev, change));
    dismissToast();
  }, [toast, dismissToast]);

  return {
    handleScannedCode,
    toast,
    flash,
    undo,
    dismissToast,
    soundOn,
    setSoundOn,
    log,
    sheet,
    openLink: (code: string) => setSheet({ kind: "link", code }),
    closeSheet: () => setSheet(null),
    addPicked,
    linkAndAdd,
  };
}
