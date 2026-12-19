"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { usePOSScanMode } from "@/lib/hooks/use-pos-scan-mode";
import { primeScanAudio } from "@/lib/pos/scan-feedback";
import { ScanModeHeader } from "./scan-mode-header";
import { ScanModeToast } from "./scan-mode-toast";
import { ScanModeCameraPanel } from "./scan-mode-camera-panel";
import { ScanModeCart } from "./scan-mode-cart";
import type { CartItem } from "@/lib/hooks/use-pos-cart";
import type { POSProduct } from "@/lib/types/product";

export interface POSScanModeProps {
  onClose: () => void;
  onCheckout: () => void;
  storeName: string;
  currencyCode?: string;
  products: POSProduct[];
  cart: CartItem[];
  total: number;
  canSellWithoutStock: boolean;
  isLocked: boolean;
  paused: boolean;
  handleAddToCart: (product: POSProduct, options?: { quiet?: boolean }) => boolean;
  updateQuantity: (id: string, quantity: number) => void;
  removeFromCart: (id: string) => void;
  onMultipleMatches: (matches: POSProduct[], code: string) => void;
  customerSlot: ReactNode;
}

export function POSScanMode(props: POSScanModeProps) {
  const { onClose, onCheckout, storeName, currencyCode, paused } = props;
  const titleId = useId();
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const scan = usePOSScanMode({
    products: props.products,
    canSellWithoutStock: props.canSellWithoutStock,
    handleAddToCart: props.handleAddToCart,
    onMultipleMatches: props.onMultipleMatches,
  });

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector('[role="dialog"][data-state="open"]')) onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);


  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onPointerDown={primeScanAudio}
      className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-white"
      style={{ paddingTop: "var(--tauri-top, env(safe-area-inset-top, 0px))" }}
    >
      <ScanModeHeader
        titleId={titleId}
        storeName={storeName}
        onClose={onClose}
        soundOn={scan.soundOn}
        onToggleSound={() => scan.setSoundOn(!scan.soundOn)}
        torchSupported={torchSupported}
        torchOn={torchOn}
        onToggleTorch={() => setTorchOn((on) => !on)}
      />
      <div className="flex min-h-0 flex-1 flex-col">
        <ScanModeCameraPanel
          onScan={(code) => scan.handleScannedCode(code, "camera")}
          paused={paused}
          flash={scan.flash}
          torchOn={torchOn}
          onTorchSupportedChange={setTorchSupported}
          toast={<ScanModeToast toast={scan.toast} currencyCode={currencyCode} onUndo={scan.undo} />}
        />
        <ScanModeCart
          cart={props.cart}
          products={props.products}
          total={props.total}
          currencyCode={currencyCode}
          canSellWithoutStock={props.canSellWithoutStock}
          isLocked={props.isLocked}
          updateQuantity={props.updateQuantity}
          removeFromCart={props.removeFromCart}
          onCheckout={onCheckout}
          customerSlot={props.customerSlot}
        />
      </div>
    </div>
  );
}
