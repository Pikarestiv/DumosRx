import { create } from "zustand";
import {
  EMPTY_CALC,
  insertValue,
  pressKey,
  type CalcHistoryEntry,
  type CalcKey,
  type CalcState,
} from "@/lib/pos/calculator/calculator-input";

export const CALCULATOR_HISTORY_LIMIT = 20;

interface PosCalculatorStore {
  isOpen: boolean;
  view: "keypad" | "history";
  calc: CalcState;
  history: CalcHistoryEntry[];
  toggle: () => void;
  close: () => void;
  showView: (view: "keypad" | "history") => void;
  press: (key: CalcKey) => void;
  insert: (plain: string) => void;
  clearHistory: () => void;
  reset: () => void;
}

const INITIAL = { isOpen: false, view: "keypad" as const, calc: EMPTY_CALC, history: [] };

export const usePosCalculator = create<PosCalculatorStore>((set) => ({
  ...INITIAL,
  toggle: () => set((s) => ({ isOpen: !s.isOpen })),
  close: () => set({ isOpen: false }),
  showView: (view) => set({ view }),
  press: (key) =>
    set((s) => {
      const { state, saved } = pressKey(s.calc, key);
      return {
        calc: state,
        history: saved ? [saved, ...s.history].slice(0, CALCULATOR_HISTORY_LIMIT) : s.history,
      };
    }),
  insert: (plain) => set((s) => ({ calc: insertValue(s.calc, plain), view: "keypad" })),
  clearHistory: () => set({ history: [] }),
  reset: () => set(INITIAL),
}));
