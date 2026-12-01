import { useCallback, useEffect, useRef, useState } from "react";
import type { Virtualizer } from "@tanstack/react-virtual";
import { toast } from "sonner";
import { useBarcodeWedge } from "@/lib/hooks/use-barcode-wedge";
import { extractScanMatchCandidates } from "@/lib/utils/gs1-parser";
import type { AuditItem } from "./stock-audits";

interface UseAuditScanJumpOptions {
  allItems: AuditItem[];
  visibleItems: AuditItem[];
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  rowVirtualizer: Virtualizer<HTMLDivElement, Element>;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  disabled?: boolean;
}

export function findAuditItemByScanCode(
  items: AuditItem[],
  rawCode: string,
): AuditItem | null {
  const candidates = extractScanMatchCandidates(rawCode);
  if (candidates.length === 0) return null;
  const candidateSet = new Set(candidates);

  for (const item of items) {
    if (item.barcode && candidateSet.has(item.barcode.trim().toLowerCase())) {
      return item;
    }
    if (item.sku && candidateSet.has(item.sku.trim().toLowerCase())) {
      return item;
    }
    if (item.batchNumbers?.some((b) => candidateSet.has(b.trim().toLowerCase()))) {
      return item;
    }
  }
  return null;
}

export function useAuditScanJump({
  allItems,
  visibleItems,
  searchInputRef,
  rowVirtualizer,
  hasActiveFilters,
  onClearFilters,
  disabled = false,
}: UseAuditScanJumpOptions) {
  const [scannerOpen, setScannerOpen] = useState(false);
  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);
  const pendingJumpIdRef = useRef<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const focusItemRow = useCallback(
    (itemId: string, index: number) => {
      rowVirtualizer.scrollToIndex(index, { align: "center" });
      setHighlightedItemId(itemId);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(() => {
        setHighlightedItemId((current) => (current === itemId ? null : current));
      }, 2400);

      requestAnimationFrame(() => {
        const input = document.getElementById(`audit-qty-${itemId}`) as HTMLInputElement | null;
        if (input) {
          input.focus();
          input.select();
        }
      });
    },
    [rowVirtualizer],
  );

  useEffect(() => {
    const targetId = pendingJumpIdRef.current;
    if (!targetId) return;
    const idx = visibleItems.findIndex((item) => item.id === targetId);
    if (idx === -1) return;
    pendingJumpIdRef.current = null;
    focusItemRow(targetId, idx);
  }, [visibleItems, focusItemRow]);

  useEffect(
    () => () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    },
    [],
  );

  const handleScanCode = useCallback(
    (rawCode: string): boolean => {
      const matched = findAuditItemByScanCode(allItems, rawCode);
      if (!matched) {
        toast.error(`No item matches barcode or lot "${rawCode.trim()}"`);
        return false;
      }

      const visibleIdx = visibleItems.findIndex((i) => i.id === matched.id);
      if (visibleIdx >= 0) {
        focusItemRow(matched.id, visibleIdx);
        toast.info(`Jumped to ${matched.name}`);
        return true;
      }

      if (hasActiveFilters) {
        pendingJumpIdRef.current = matched.id;
        onClearFilters();
        toast.info(`Cleared filters and jumped to ${matched.name}`);
        return true;
      }
      return false;
    },
    [allItems, visibleItems, hasActiveFilters, onClearFilters, focusItemRow],
  );

  useBarcodeWedge({
    onScan: (code) => {
      handleScanCode(code);
    },
    searchInputRef,
    disabled: disabled || scannerOpen,
  });

  return {
    scannerOpen,
    setScannerOpen,
    highlightedItemId,
    handleScanCode,
  };
}
