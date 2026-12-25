"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

export function CurrentYear({ fallback }: { fallback: number }) {
  return useSyncExternalStore(subscribe, () => new Date().getFullYear(), () => fallback);
}
