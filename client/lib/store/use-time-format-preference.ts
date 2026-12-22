import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { STORAGE_KEYS } from "@/lib/storage-keys";

export type TimeFormat = "12h" | "24h";

interface TimeFormatPreferenceState {
  timeFormat: TimeFormat;
  showClockSeconds: boolean;
  setTimeFormat: (timeFormat: TimeFormat) => void;
  setShowClockSeconds: (showClockSeconds: boolean) => void;
}

export const DEFAULT_TIME_FORMAT: TimeFormat = "12h";
export const DEFAULT_SHOW_CLOCK_SECONDS = true;

type StoredPreference = Pick<TimeFormatPreferenceState, "timeFormat" | "showClockSeconds">;

export function sanitizeTimeFormatPreference(persisted: unknown): StoredPreference {
  const value = (persisted ?? {}) as Partial<Record<keyof StoredPreference, unknown>>;
  return {
    timeFormat: value.timeFormat === "12h" || value.timeFormat === "24h" ? value.timeFormat : DEFAULT_TIME_FORMAT,
    showClockSeconds:
      typeof value.showClockSeconds === "boolean" ? value.showClockSeconds : DEFAULT_SHOW_CLOCK_SECONDS,
  };
}

export const useTimeFormatPreference = create<TimeFormatPreferenceState>()(
  persist(
    (set) => ({
      timeFormat: DEFAULT_TIME_FORMAT,
      showClockSeconds: DEFAULT_SHOW_CLOCK_SECONDS,
      setTimeFormat: (timeFormat) => set({ timeFormat }),
      setShowClockSeconds: (showClockSeconds) => set({ showClockSeconds }),
    }),
    {
      name: STORAGE_KEYS.timeFormatPreference,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ timeFormat, showClockSeconds }) => ({ timeFormat, showClockSeconds }),
      migrate: (persisted) => sanitizeTimeFormatPreference(persisted),
      merge: (persisted, current) => ({ ...current, ...sanitizeTimeFormatPreference(persisted) }),
    },
  ),
);

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEYS.timeFormatPreference) void useTimeFormatPreference.persist.rehydrate();
  });
}
