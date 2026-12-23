import { useCallback, useEffect, useRef } from "react";
import { WEDGE_MAX_KEY_GAP_MS, WEDGE_MIN_CODE_LENGTH } from "@/lib/hooks/use-barcode-wedge";
import type { CalcKey } from "@/lib/pos/calculator/calculator-input";

const KEY_MAP = new Map<string, CalcKey>([
  ...["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "+", "-", "%", "="].map((k) => [k, k as CalcKey] as const),
  [",", "."], ["*", "×"], ["x", "×"], ["X", "×"], ["/", "÷"],
  ["Enter", "="], ["Backspace", "⌫"], ["Delete", "AC"], ["c", "AC"], ["C", "AC"],
]);

export const CALCULATOR_KEY_SETTLE_MS = WEDGE_MAX_KEY_GAP_MS + 30;

export function useCalculatorKeyboard(press: (key: CalcKey) => void, onEscape: () => void) {
  const pending = useRef<{ keys: CalcKey[]; burst: boolean; lastAt: number }>({ keys: [], burst: true, lastAt: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    const { keys, burst } = pending.current;
    pending.current = { keys: [], burst: true, lastAt: 0 };
    if (burst && keys.length >= WEDGE_MIN_CODE_LENGTH) return;
    keys.forEach(press);
  }, [press]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return useCallback(
    (event: React.KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onEscape();
        return;
      }
      const key = KEY_MAP.get(event.key);
      if (!key) return;
      event.preventDefault();
      event.stopPropagation();
      const now = Date.now();
      const queue = pending.current;
      if (queue.keys.length > 0 && now - queue.lastAt > WEDGE_MAX_KEY_GAP_MS) queue.burst = false;
      queue.keys.push(key);
      queue.lastAt = now;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, CALCULATOR_KEY_SETTLE_MS);
    },
    [flush, onEscape],
  );
}
