"use client";

import { useState, useEffect } from "react";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { formatDateSafe } from "@/lib/utils/date-utils";

export function LiveClock() {
  const hydrated = useHydrated();
  const [currentTime, setCurrentTime] = useState(() => new Date());

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTime(new Date());
    }, 15_000);
    return () => clearInterval(interval);
  }, []);

  if (!hydrated) return null;

  return (
    <span className="text-sm text-muted-foreground hidden md:inline-flex bg-accent/10 px-3 py-1 rounded-full items-center font-mono">
      {formatDateSafe(currentTime, "HH:mm", "")}
    </span>
  );
}
