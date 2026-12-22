import { create } from "zustand";

interface OnlineOrdersModalStore {
  isOpen: boolean;
  focusOrderId: string | null;
  onOpen: (orderId?: string | null) => void;
  onClose: () => void;
}

export const useOnlineOrdersModal = create<OnlineOrdersModalStore>((set) => ({
  isOpen: false,
  focusOrderId: null,
  onOpen: (orderId = null) => set({ isOpen: true, focusOrderId: orderId }),
  onClose: () => set({ isOpen: false, focusOrderId: null }),
}));
