"use client";

import type { ReactNode } from "react";
import { CameraOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { BarcodeCamera } from "@/components/scanner/barcode-camera";
import type { ScanFeedbackKind } from "@/lib/pos/scan-feedback";

interface ScanModeCameraPanelProps {
  onScan: (code: string) => void;
  decodePaused: boolean;
  cameraOn: boolean;
  onToggleCamera: () => void;
  flash: ScanFeedbackKind | null;
  torchOn: boolean;
  onTorchSupportedChange: (supported: boolean) => void;
  toast: ReactNode;
}

const FRAME_TONE: Record<ScanFeedbackKind | "none", string> = {
  none: "border-white/85",
  success: "border-emerald-500",
  error: "border-destructive",
};

const CAMERA_BOX = "h-[300px] w-full lg:h-[420px] lg:rounded-3xl";

export function ScanModeCameraPanel({
  onScan,
  decodePaused,
  cameraOn,
  onToggleCamera,
  flash,
  torchOn,
  onTorchSupportedChange,
  toast,
}: ScanModeCameraPanelProps) {
  const toggle = (
    <button
      type="button"
      onClick={onToggleCamera}
      className="hidden h-10 items-center rounded-full bg-white/15 px-4 text-sm font-semibold text-white outline-none hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/70 cursor-pointer lg:flex"
    >
      {cameraOn ? "Pause camera" : "Resume camera"}
    </button>
  );

  return (
    <div className="relative z-10 shrink-0 pb-10 lg:pb-0">
      {cameraOn ? (
        <BarcodeCamera
          onScan={onScan}
          paused={decodePaused}
          torchOn={torchOn}
          onTorchSupportedChange={onTorchSupportedChange}
          allowSwitch
          controls={toggle}
          className={CAMERA_BOX}
        >
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-4">
            <div
              data-testid="scan-frame"
              data-flash={flash ?? "none"}
              className={cn(
                "relative h-[120px] w-full max-w-[290px] overflow-hidden rounded-2xl border-[3px] transition-colors duration-200 lg:h-[150px] lg:max-w-[400px]",
                FRAME_TONE[flash ?? "none"],
              )}
            >
              {!decodePaused && (
                <div className="absolute inset-x-3 top-0 h-0.5 bg-primary animate-scan-line motion-reduce:hidden" />
              )}
            </div>
            <p className="text-sm text-white/80">
              {decodePaused ? "Scanning paused" : "Hold steady over the barcode"}
            </p>
          </div>
        </BarcodeCamera>
      ) : (
        <div className={cn("relative flex flex-col items-center justify-center gap-2 bg-slate-900 text-white/80", CAMERA_BOX)}>
          <CameraOff className="h-6 w-6" aria-hidden="true" />
          <p className="text-sm">Camera paused. The barcode box still works.</p>
          <div className="absolute right-4 top-4">{toggle}</div>
        </div>
      )}
      <div className="absolute inset-x-4 bottom-0 z-10 translate-y-1/3 lg:inset-x-auto lg:bottom-4 lg:left-4 lg:w-[min(28rem,calc(100%-2rem))] lg:translate-y-0">
        {toast}
      </div>
    </div>
  );
}
