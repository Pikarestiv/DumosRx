"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { usePOSScanMode } from "@/lib/hooks/use-pos-scan-mode";
import { DESKTOP_MEDIA_QUERY, useMediaQuery } from "@/lib/hooks/use-media-query";
import { useBarcodeWedge } from "@/lib/hooks/use-barcode-wedge";
import { useHidScannerStore } from "@/lib/hooks/use-hid-scanner-seen";
import { primeScanAudio } from "@/lib/pos/scan-feedback";
import { ScanModeHeader } from "./scan-mode-header";
import { ScanModeDesktopHeader } from "./scan-mode-desktop-header";
import { ScanModeToast } from "./scan-mode-toast";
import { ScanModeCameraPanel } from "./scan-mode-camera-panel";
import { ScanModeBarcodeInput } from "./scan-mode-barcode-input";
import { ScanModeLog } from "./scan-mode-log";
import { ScanModeCart } from "./scan-mode-cart";
import { ScanModeSheet } from "./scan-mode-sheet";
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
  customerSlot: ReactNode;
  canManageProducts: boolean;
  onSearchProducts: () => void;
  onNewProduct: (code: string) => void;
}

export function POSScanMode(props: POSScanModeProps) {
  const { onClose, onCheckout, storeName, currencyCode, paused } = props;
  const titleId = useId();
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(true);
  const isDesktop = useMediaQuery(DESKTOP_MEDIA_QUERY);
  const scan = usePOSScanMode({
    products: props.products,
    canSellWithoutStock: props.canSellWithoutStock,
    handleAddToCart: props.handleAddToCart,
    blockOnUnknown: !isDesktop,
  });
  const { sheet, closeSheet, handleScannedCode } = scan;
  const scannerReady = useHidScannerStore((state) => state.seen);
  useBarcodeWedge({ onScan: (code) => handleScannedCode(code, "hid"), disabled: paused });

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector('[role="dialog"][data-state="open"]')) return;
      if (sheet) closeSheet();
      else onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose, sheet, closeSheet]);

  const linkAction = props.canManageProducts ? scan.openLink : undefined;

  const toggleSound = () => scan.setSoundOn(!scan.soundOn);

  return (
    <section
      aria-labelledby={titleId}
      onPointerDown={primeScanAudio}
      className="fixed inset-0 z-50 flex flex-col bg-slate-950 pt-[var(--tauri-top,env(safe-area-inset-top,0px))] text-white lg:relative lg:z-auto lg:h-full lg:min-w-0 lg:flex-1 lg:bg-background lg:pt-0 lg:text-foreground"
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
          scannerReady={scannerReady}
          torchSupported={torchSupported}
          torchOn={torchOn}
          onToggleTorch={() => setTorchOn((on) => !on)}
        />
      </div>
      <ScanModeDesktopHeader
        storeName={storeName}
        onExit={onClose}
        soundOn={scan.soundOn}
        onToggleSound={toggleSound}
        scannerReady={scannerReady}
      />
      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(320px,420px)] lg:grid-rows-[minmax(0,1fr)] lg:gap-6 lg:overflow-hidden lg:p-6">
        <div className="flex shrink-0 flex-col lg:min-h-0 lg:gap-6 lg:overflow-y-auto">
          <ScanModeCameraPanel
            onScan={(code) => scan.handleScannedCode(code, "camera")}
            decodePaused={paused || sheet !== null}
            cameraOn={cameraOn}
            onToggleCamera={() => setCameraOn((on) => !on)}
            flash={scan.flash}
            torchOn={torchOn}
            onTorchSupportedChange={setTorchSupported}
            toast={<ScanModeToast toast={scan.toast} currencyCode={currencyCode} onUndo={scan.undo} onLink={linkAction} />}
          />
          <div className="hidden flex-col gap-6 lg:flex">
            <ScanModeBarcodeInput onSubmit={(code) => scan.handleScannedCode(code, "manual")} />
            <ScanModeLog entries={scan.log} onLink={linkAction} />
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
      {sheet && (
        <ScanModeSheet
          sheet={sheet}
          products={props.products}
          currencyCode={currencyCode}
          canManageProducts={props.canManageProducts}
          onLinkStart={scan.openLink}
          onLink={scan.linkAndAdd}
          onPick={scan.addPicked}
          onSearch={props.onSearchProducts}
          onNewProduct={(code) => {
            closeSheet();
            props.onNewProduct(code);
          }}
          onClose={closeSheet}
        />
      )}
    </section>
  );
}
