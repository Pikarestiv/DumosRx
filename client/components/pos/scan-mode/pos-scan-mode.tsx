"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { BarcodeCamera } from "@/components/scanner/barcode-camera";
import { usePOSScanMode } from "@/lib/hooks/use-pos-scan-mode";
import { primeScanAudio } from "@/lib/pos/scan-feedback";
import { ScanModeHeader } from "./scan-mode-header";
import { ScanModeToast } from "./scan-mode-toast";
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

  const frameTone =
    scan.flash === "success" ? "border-emerald-400" : scan.flash === "error" ? "border-red-500" : "border-white/85";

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
      <div className="relative z-10 shrink-0 pb-10">
        <BarcodeCamera
          onScan={(code) => scan.handleScannedCode(code, "camera")}
          paused={paused}
          torchOn={torchOn}
          onTorchSupportedChange={setTorchSupported}
          className="h-[300px] w-full"
        >
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-4">
            <div
              data-testid="scan-frame"
              data-flash={scan.flash ?? "none"}
              className={cn(
                "relative h-[120px] w-full max-w-[290px] overflow-hidden rounded-2xl border-[3px] transition-colors duration-200",
                frameTone,
              )}
            >
              <div className="absolute inset-x-3 top-0 h-0.5 bg-emerald-400 animate-scan-line motion-reduce:hidden" />
            </div>
            <p className="text-sm text-white/80">Hold steady over the barcode</p>
          </div>
        </BarcodeCamera>
        <div className="absolute inset-x-4 bottom-0 z-10 translate-y-1/3">
          <ScanModeToast toast={scan.toast} currencyCode={currencyCode} onUndo={scan.undo} />
        </div>
      </div>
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
  );
}
