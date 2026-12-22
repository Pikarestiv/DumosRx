"use client";

import { useState, useEffect } from "react";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { displayTimePattern, formatDateExact } from "@/lib/utils/date-utils";
import { useTimeFormatPreference } from "@/lib/store/use-time-format-preference";

export function LiveClock() {
  const hydrated = useHydrated();
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const timeFormat = useTimeFormatPreference((s) => s.timeFormat);
  const showSeconds = useTimeFormatPreference((s) => s.showClockSeconds);

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTime(new Date());
    }, 1_000);
    return () => clearInterval(interval);
  }, []);

  if (!hydrated) return null;

  return (
    <span className="text-sm text-muted-foreground hidden md:inline-flex bg-accent/10 px-3 py-1 rounded-full items-center font-mono">
      {formatDateExact(currentTime, displayTimePattern(showSeconds ? "HH:mm:ss" : "HH:mm", timeFormat), "")}
    </span>
  );
}
