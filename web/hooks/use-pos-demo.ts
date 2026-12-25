"use client";

import { useEffect, useReducer } from "react";
import { demoReducer, initialDemoState } from "@/lib/landing/pos-demo";

export const SEND_DELAY_MS = 900;
export const SLIDE_OUT_MS = 520;

export function usePosDemo() {
  const [state, dispatch] = useReducer(demoReducer, initialDemoState);
  const shouldSend = state.online && state.waiting.length > 0;

  useEffect(() => {
    if (!shouldSend) return;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let finish: ReturnType<typeof setTimeout> | undefined;
    const start = setTimeout(() => {
      if (reduceMotion) {
        dispatch({ type: "finishSending" });
        return;
      }
      dispatch({ type: "startSending" });
      finish = setTimeout(() => dispatch({ type: "finishSending" }), SLIDE_OUT_MS);
    }, SEND_DELAY_MS);
    return () => {
      clearTimeout(start);
      clearTimeout(finish);
    };
  }, [shouldSend, state.waiting.length]);

  return {
    state,
    add: (index: number) => dispatch({ type: "add", index }),
    charge: () => dispatch({ type: "charge" }),
    toggleNetwork: () => dispatch({ type: "toggleNetwork" }),
  };
}
