"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { BarcodeCamera } from "@/components/scanner/barcode-camera";
import type { ScanFeedbackKind } from "@/lib/pos/scan-feedback";

interface ScanModeCameraPanelProps {
  onScan: (code: string) => void;
  paused: boolean;
  flash: ScanFeedbackKind | null;
  torchOn: boolean;
  onTorchSupportedChange: (supported: boolean) => void;
  toast: ReactNode;
  className?: string;
}

const FRAME_TONE: Record<ScanFeedbackKind | "none", string> = {
  none: "border-white/85",
  success: "border-emerald-500",
  error: "border-destructive",
};

export function ScanModeCameraPanel({
  onScan,
  paused,
  flash,
  torchOn,
  onTorchSupportedChange,
  toast,
  className,
}: ScanModeCameraPanelProps) {
  return (
    <div className={cn("relative z-10 shrink-0 pb-10", className)}>
      <BarcodeCamera
        onScan={onScan}
        paused={paused}
        torchOn={torchOn}
        onTorchSupportedChange={onTorchSupportedChange}
        className="h-[300px] w-full"
      >
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-4">
          <div
            data-testid="scan-frame"
            data-flash={flash ?? "none"}
            className={cn(
              "relative h-[120px] w-full max-w-[290px] overflow-hidden rounded-2xl border-[3px] transition-colors duration-200",
              FRAME_TONE[flash ?? "none"],
            )}
          >
            <div className="absolute inset-x-3 top-0 h-0.5 bg-primary animate-scan-line motion-reduce:hidden" />
          </div>
          <p className="text-sm text-white/80">Hold steady over the barcode</p>
        </div>
      </BarcodeCamera>
      <div className="absolute inset-x-4 bottom-0 z-10 translate-y-1/3">{toast}</div>
    </div>
  );
}
