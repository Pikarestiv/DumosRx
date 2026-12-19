"use client";

import { useEffect, type ReactNode } from "react";
import { CameraOff, Loader2, SwitchCamera } from "lucide-react";
import { cn } from "@/lib/utils";
import { useBarcodeCamera, type CameraStatus } from "@/lib/hooks/use-barcode-camera";
import { SCAN_FORMATS, type ScanFormat } from "@/lib/barcode/scan-decoder-config";

interface BarcodeCameraProps {
  onScan: (code: string) => void;
  formats?: readonly ScanFormat[];
  paused?: boolean;
  torchOn?: boolean;
  onTorchSupportedChange?: (supported: boolean) => void;
  className?: string;
  children?: ReactNode;
  allowSwitch?: boolean;
  controls?: ReactNode;
  onStatusChange?: (status: CameraStatus) => void;
}

const STATUS_MESSAGES: Partial<Record<CameraStatus, string>> = {
  denied: "Camera access is blocked. Allow it in your browser settings, or type or scan the barcode another way.",
  unavailable: "No camera found on this device.",
  error: "The camera scanner could not start. Close and reopen to try again.",
};

export function BarcodeCamera({
  onScan,
  formats = SCAN_FORMATS,
  paused = false,
  torchOn = false,
  onTorchSupportedChange,
  className,
  children,
  allowSwitch = false,
  controls,
  onStatusChange,
}: BarcodeCameraProps) {
  const { videoRef, status, torchSupported, setTorchOn, canSwitchCamera, switchCamera } = useBarcodeCamera({
    formats,
    onScan,
    paused,
  });

  useEffect(() => {
    onStatusChange?.(status);
  }, [status, onStatusChange]);

  useEffect(() => {
    onTorchSupportedChange?.(torchSupported);
  }, [torchSupported, onTorchSupportedChange]);

  useEffect(() => {
    if (torchSupported && status === "running") void setTorchOn(torchOn);
  }, [torchOn, torchSupported, status, setTorchOn]);

  const message = STATUS_MESSAGES[status];

  return (
    <div className={cn("relative overflow-hidden bg-black", className)}>
      <video
        ref={videoRef}
        muted
        playsInline
        autoPlay
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover"
      />
      {status === "starting" && (
        <div className="absolute inset-0 flex items-center justify-center text-white/70">
          <Loader2 className="h-6 w-6 animate-spin" aria-label="Starting camera" />
        </div>
      )}
      {message ? (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-sm text-white/80">
          <CameraOff className="h-6 w-6" aria-hidden="true" />
          {message}
        </div>
      ) : (
        children
      )}
      {(controls || (allowSwitch && canSwitchCamera)) && (
        <div className="absolute right-4 top-4 z-10 flex gap-2">
          {allowSwitch && canSwitchCamera && (
            <button
              type="button"
              aria-label="Switch camera"
              onClick={() => void switchCamera()}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white outline-none hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/70 cursor-pointer"
            >
              <SwitchCamera className="h-5 w-5" />
            </button>
          )}
          {controls}
        </div>
      )}
    </div>
  );
}
