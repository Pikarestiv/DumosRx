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

export const useTimeFormatPreference = create<TimeFormatPreferenceState>()(
  persist(
    (set) => ({
      timeFormat: DEFAULT_TIME_FORMAT,
      showClockSeconds: true,
      setTimeFormat: (timeFormat) => set({ timeFormat }),
      setShowClockSeconds: (showClockSeconds) => set({ showClockSeconds }),
    }),
    {
      name: STORAGE_KEYS.timeFormatPreference,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ timeFormat, showClockSeconds }) => ({ timeFormat, showClockSeconds }),
    },
  ),
);
