import { create } from "zustand";
import type { POSProduct } from "@/lib/types/product";

interface DevicePickerState {
  product: POSProduct | null;
  open: (product: POSProduct) => void;
  close: () => void;
}

export const useDevicePicker = create<DevicePickerState>((set) => ({
  product: null,
  open: (product) => set({ product }),
  close: () => set({ product: null }),
}));
