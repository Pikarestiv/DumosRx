import { create } from "zustand";

interface HidScannerState {
  seen: boolean;
  markSeen: () => void;
}

export const useHidScannerStore = create<HidScannerState>((set) => ({
  seen: false,
  markSeen: () => set({ seen: true }),
}));
