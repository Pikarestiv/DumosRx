import { useState } from "react";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { useHydrated } from "@/lib/hooks/use-hydrated";

export function useScanSoundPreference() {
  const hydrated = useHydrated();
  const [chosen, setChosen] = useState<boolean | null>(null);
  let stored = true;
  if (hydrated && chosen === null) {
    try {
      stored = localStorage.getItem(STORAGE_KEYS.scanModeSound) !== "off";
    } catch {}
  }
  const soundOn = chosen ?? stored;
  const setSoundOn = (value: boolean) => {
    setChosen(value);
    try {
      localStorage.setItem(STORAGE_KEYS.scanModeSound, value ? "on" : "off");
    } catch {}
  };
  return { soundOn, setSoundOn };
}
