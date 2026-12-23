"use client";

import { useSyncExternalStore } from "react";

const TICK_MS = 1000;
const listeners = new Set<() => void>();
let now = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;

function sync(): void {
  const shouldRun = listeners.size > 0 && (typeof document === "undefined" || document.visibilityState !== "hidden");
  if (shouldRun && !timer) {
    timer = setInterval(() => {
      now = Date.now();
      for (const fn of listeners) fn();
    }, TICK_MS);
  } else if (!shouldRun && timer) {
    clearInterval(timer);
    timer = null;
  }
}

function onVisibility(): void {
  now = Date.now();
  sync();
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  if (listeners.size === 0 && typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }
  listeners.add(fn);
  now = Date.now();
  sync();
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0 && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibility);
    }
    sync();
  };
}

/** One shared one-second clock for ages and countdowns, paused while the page is hidden. */
export function useSharedNow(): number {
  return useSyncExternalStore(subscribe, () => now, () => now);
}
