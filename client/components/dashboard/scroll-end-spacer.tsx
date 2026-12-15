"use client";

import { useEffect, useState, type RefObject } from "react";

interface ScrollEndSpacerProps {
  mainRef: RefObject<HTMLElement | null>;
}

export function ScrollEndSpacer({ mainRef }: ScrollEndSpacerProps) {
  const [top, setTop] = useState<number | null>(null);

  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      setTop(main.scrollHeight > main.clientHeight + 1 ? main.offsetTop + main.scrollHeight : null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(main);
    const mutationObserver = new MutationObserver(schedule);
    mutationObserver.observe(main, { subtree: true, childList: true, attributes: true, characterData: true });
    main.addEventListener("load", schedule, true);
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      main.removeEventListener("load", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [mainRef]);

  if (top === null) return null;
  return (
    <div
      aria-hidden
      data-testid="scroll-end-spacer"
      className="pointer-events-none absolute inset-x-0 h-[calc(1rem+var(--tauri-bottom,env(safe-area-inset-bottom,0px)))]"
      style={{ top }}
    />
  );
}
