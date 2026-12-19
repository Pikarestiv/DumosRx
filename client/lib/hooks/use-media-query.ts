import { useSyncExternalStore } from "react";

export const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";

export function useMediaQuery(mediaQuery: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
      const list = window.matchMedia(mediaQuery);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(mediaQuery).matches,
    () => false,
  );
}
