"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { usePOSScanMode } from "@/lib/hooks/use-pos-scan-mode";
import { primeScanAudio } from "@/lib/pos/scan-feedback";
import { ScanModeHeader } from "./scan-mode-header";
import { ScanModeDesktopHeader } from "./scan-mode-desktop-header";
import { ScanModeToast } from "./scan-mode-toast";
import { ScanModeCameraPanel } from "./scan-mode-camera-panel";
import { ScanModeBarcodeInput } from "./scan-mode-barcode-input";
import { ScanModeLog } from "./scan-mode-log";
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
  subtotal: number;
  discount: number;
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
  const [cameraOn, setCameraOn] = useState(true);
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

  const toggleSound = () => scan.setSoundOn(!scan.soundOn);

  return (
    <section
      aria-labelledby={titleId}
      onPointerDown={primeScanAudio}
      className="fixed inset-0 z-50 flex flex-col bg-slate-950 pt-[var(--tauri-top,env(safe-area-inset-top,0px))] text-white lg:static lg:z-auto lg:h-full lg:min-w-0 lg:flex-1 lg:bg-background lg:pt-0 lg:text-foreground"
    >
      <h2 id={titleId} className="sr-only">
        Scan items
      </h2>
      <div className="lg:hidden">
        <ScanModeHeader
          storeName={storeName}
          onClose={onClose}
          soundOn={scan.soundOn}
          onToggleSound={toggleSound}
          torchSupported={torchSupported}
          torchOn={torchOn}
          onToggleTorch={() => setTorchOn((on) => !on)}
        />
      </div>
      <ScanModeDesktopHeader storeName={storeName} onExit={onClose} soundOn={scan.soundOn} onToggleSound={toggleSound} />
      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(320px,420px)] lg:items-start lg:gap-6 lg:overflow-y-auto lg:p-6">
        <div className="flex shrink-0 flex-col lg:gap-6">
          <ScanModeCameraPanel
            onScan={(code) => scan.handleScannedCode(code, "camera")}
            decodePaused={paused}
            cameraOn={cameraOn}
            onToggleCamera={() => setCameraOn((on) => !on)}
            flash={scan.flash}
            torchOn={torchOn}
            onTorchSupportedChange={setTorchSupported}
            toast={<ScanModeToast toast={scan.toast} currencyCode={currencyCode} onUndo={scan.undo} />}
          />
          <div className="hidden flex-col gap-6 lg:flex">
            <ScanModeBarcodeInput onSubmit={(code) => scan.handleScannedCode(code, "manual")} />
            <ScanModeLog entries={scan.log} />
          </div>
        </div>
        <ScanModeCart
          cart={props.cart}
          products={props.products}
          subtotal={props.subtotal}
          discount={props.discount}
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
    </section>
  );
}
