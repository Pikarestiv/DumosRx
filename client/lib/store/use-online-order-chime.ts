import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { STORAGE_KEYS } from "@/lib/storage-keys";

interface OnlineOrderChimeState {
  chimeEnabled: boolean;
  setChimeEnabled: (chimeEnabled: boolean) => void;
}

export function sanitizeChimePreference(persisted: unknown): Pick<OnlineOrderChimeState, "chimeEnabled"> {
  const value = (persisted ?? {}) as { chimeEnabled?: unknown };
  return { chimeEnabled: typeof value.chimeEnabled === "boolean" ? value.chimeEnabled : true };
}

// Per device, on by default (online-order design D-15): unattended tills are why orders were missed.
export const useOnlineOrderChime = create<OnlineOrderChimeState>()(
  persist(
    (set) => ({
      chimeEnabled: true,
      setChimeEnabled: (chimeEnabled) => set({ chimeEnabled }),
    }),
    {
      name: STORAGE_KEYS.onlineOrderChime,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ chimeEnabled }) => ({ chimeEnabled }),
      migrate: (persisted) => sanitizeChimePreference(persisted),
      merge: (persisted, current) => ({ ...current, ...sanitizeChimePreference(persisted) }),
    },
  ),
);
