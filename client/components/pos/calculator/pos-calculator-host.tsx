"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useDraggablePanel, type PanelPoint } from "@/lib/hooks/use-draggable-panel";
import { usePosCalculator } from "@/lib/store/use-pos-calculator";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { KEEPS_MODAL_OPEN_ATTRIBUTE } from "@/components/ui/responsive-modal";
import { CalculatorContent } from "./calculator-content";

const PANEL_WIDTH = 320;
const EDITABLE_SELECTOR = "input, textarea, select, [contenteditable='true'], [contenteditable='']";
const GAP = 16;

interface PosCalculatorHostProps {
  cartTotal: number;
  currencyCode?: string;
}

function initialPanelPoint(): PanelPoint {
  const dialog = document.querySelector('[data-slot="dialog-content"]')?.getBoundingClientRect();
  if (dialog) {
    const roomRight = window.innerWidth - dialog.right - GAP >= PANEL_WIDTH;
    const x = roomRight ? dialog.right + GAP : dialog.left - GAP - PANEL_WIDTH;
    return { x: x >= 0 ? x : window.innerWidth - PANEL_WIDTH - GAP, y: dialog.top };
  }
  const cart = document.querySelector("[data-pos-cart-column]")?.getBoundingClientRect();
  const header = document.querySelector("[data-pos-header]")?.getBoundingClientRect();
  const right = cart && cart.width > 0 ? cart.left - GAP : window.innerWidth - GAP;
  return { x: right - PANEL_WIDTH, y: (header?.bottom ?? 0) + 72 };
}

function useAltCShortcut(toggle: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.code !== "KeyC") return;
      if (event.target instanceof Element && event.target.closest(EDITABLE_SELECTOR)) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggle]);
}

function DesktopPanel({ cartTotal, currencyCode }: PosCalculatorHostProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const { position, place, handleProps } = useDraggablePanel(panelRef);

  useLayoutEffect(() => {
    if (!position) place(initialPanelPoint());
  }, [position, place]);

  return createPortal(
    <section
      ref={panelRef}
      {...{ [KEEPS_MODAL_OPEN_ATTRIBUTE]: "" }}
      aria-label="Calculator"
      onMouseDown={(event) => {
        if (!(event.target as HTMLElement).closest("[data-calculator-display]")) event.preventDefault();
      }}
      style={{ left: position?.x ?? 0, top: position?.y ?? 0, width: PANEL_WIDTH, visibility: position ? "visible" : "hidden" }}
      className="pointer-events-auto fixed z-[60] flex max-h-[calc(100dvh-1rem)] flex-col overflow-y-auto rounded-3xl border bg-background/95 p-4 shadow-xl backdrop-blur-sm"
    >
      <CalculatorContent cartTotal={cartTotal} currencyCode={currencyCode} compact dragHandleProps={handleProps} />
    </section>,
    document.body,
  );
}

export function PosCalculatorHost({ cartTotal, currencyCode }: PosCalculatorHostProps) {
  const isOpen = usePosCalculator((s) => s.isOpen);
  const toggle = usePosCalculator((s) => s.toggle);
  const close = usePosCalculator((s) => s.close);
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const hydrated = useHydrated();
  useAltCShortcut(toggle);

  if (!hydrated) return null;
  if (isDesktop) return isOpen ? <DesktopPanel cartTotal={cartTotal} currencyCode={currencyCode} /> : null;

  return (
    <Drawer open={isOpen} onOpenChange={(open) => !open && close()}>
      <DrawerContent
        {...{ [KEEPS_MODAL_OPEN_ATTRIBUTE]: "" }}
        className="flex max-h-[95dvh] flex-col rounded-t-3xl px-4"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onMouseDown={(event) => {
          if (!(event.target as HTMLElement).closest("[data-calculator-display]")) event.preventDefault();
        }}
      >
        <DrawerTitle className="sr-only">Calculator</DrawerTitle>
        <DrawerDescription className="sr-only">A scratch calculator. It never changes the sale.</DrawerDescription>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pt-2">
          <CalculatorContent cartTotal={cartTotal} currencyCode={currencyCode} compact={false} />
        </div>
      </DrawerContent>
    </Drawer>
  );
}
