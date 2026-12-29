"use client";

import { useEffect, useState } from "react";
import { getLocalTodayDate } from "@/lib/utils";

const msUntilNextLocalMidnight = () => {
  const next = new Date();
  next.setHours(24, 0, 0, 0);
  return next.getTime() - Date.now();
};

export function useLocalDay(): string {
  const [day, setDay] = useState(getLocalTodayDate);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      setDay(getLocalTodayDate());
      clearTimeout(timer);
      timer = setTimeout(refresh, msUntilNextLocalMidnight());
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return day;
}
