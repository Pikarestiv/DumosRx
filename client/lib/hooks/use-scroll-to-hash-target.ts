import { useEffect } from "react";

const HIGHLIGHT_CLASSES = ["ring-2", "ring-primary", "ring-offset-2", "ring-offset-background", "rounded-md"];
const HIGHLIGHT_MS = 2000;
const WAIT_FOR_TARGET_MS = 5000;

function reveal(element: HTMLElement): number {
  element.scrollIntoView({ block: "center", behavior: "smooth" });
  if (element.matches("input, textarea, select")) element.focus({ preventScroll: true });
  element.classList.add(...HIGHLIGHT_CLASSES);
  return window.setTimeout(() => element.classList.remove(...HIGHLIGHT_CLASSES), HIGHLIGHT_MS);
}

export function useScrollToHashTarget() {
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;

    let highlightTimer: number | undefined;
    const observer = new MutationObserver(() => {
      const element = document.getElementById(id);
      if (!element) return;
      stopWaiting();
      highlightTimer = reveal(element);
    });
    const giveUpTimer = window.setTimeout(() => stopWaiting(), WAIT_FOR_TARGET_MS);
    function stopWaiting() {
      observer.disconnect();
      window.clearTimeout(giveUpTimer);
    }

    const existing = document.getElementById(id);
    if (existing) {
      stopWaiting();
      highlightTimer = reveal(existing);
    } else {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    return () => {
      stopWaiting();
      window.clearTimeout(highlightTimer);
    };
  }, []);
}
