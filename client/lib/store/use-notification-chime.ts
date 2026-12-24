import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { STORAGE_KEYS } from "@/lib/storage-keys";

interface NotificationChimeState {
  chimeEnabled: boolean;
  setChimeEnabled: (chimeEnabled: boolean) => void;
}

export function sanitizeChimePreference(persisted: unknown): Pick<NotificationChimeState, "chimeEnabled"> {
  const value = (persisted ?? {}) as { chimeEnabled?: unknown };
  return { chimeEnabled: typeof value.chimeEnabled === "boolean" ? value.chimeEnabled : true };
}

export const useNotificationChime = create<NotificationChimeState>()(
  persist(
    (set) => ({
      chimeEnabled: true,
      setChimeEnabled: (chimeEnabled) => set({ chimeEnabled }),
    }),
    {
      name: STORAGE_KEYS.notificationChime,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ chimeEnabled }) => ({ chimeEnabled }),
      migrate: (persisted) => sanitizeChimePreference(persisted),
      merge: (persisted, current) => ({ ...current, ...sanitizeChimePreference(persisted) }),
    },
  ),
);
