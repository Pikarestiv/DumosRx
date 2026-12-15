import { useState } from "react";
import { WEDGE_MAX_KEY_GAP_MS, WEDGE_MIN_CODE_LENGTH } from "@/lib/hooks/use-barcode-wedge";

export const SCAN_BURST_MAX_KEY_GAP_MS = WEDGE_MAX_KEY_GAP_MS;

interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

export function createScanBurstDetector(maxGapMs = SCAN_BURST_MAX_KEY_GAP_MS) {
  let buffer = "";
  let lastAt = Number.NEGATIVE_INFINITY;

  return {
    onKey(event: KeyLike, at: number): string | null {
      const withinBurst = at - lastAt <= maxGapMs;
      if (event.ctrlKey || event.metaKey || event.altKey) {
        buffer = "";
        return null;
      }
      if (event.key === "Enter") {
        const code = withinBurst ? buffer : "";
        buffer = "";
        return code.length >= WEDGE_MIN_CODE_LENGTH ? code : null;
      }
      if (event.key.length === 1) {
        buffer = buffer && withinBurst ? buffer + event.key : event.key;
        lastAt = at;
      } else if (event.key !== "Shift") {
        buffer = "";
      }
      return null;
    },
  };
}

export function useScanBurst() {
  const [detector] = useState(() => createScanBurstDetector());
  return detector;
}
