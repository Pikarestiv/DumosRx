"use client";

import { useEffect, type ReactNode } from "react";
import { CameraOff, Loader2 } from "lucide-react";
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
}

const STATUS_MESSAGES: Partial<Record<CameraStatus, string>> = {
  denied: "Camera access is blocked. Allow it in your browser settings, or type or scan the barcode another way.",
  unavailable: "No camera found on this device.",
  error: "The camera could not start. Close and reopen to try again.",
};

export function BarcodeCamera({
  onScan,
  formats = SCAN_FORMATS,
  paused = false,
  torchOn = false,
  onTorchSupportedChange,
  className,
  children,
}: BarcodeCameraProps) {
  const { videoRef, status, torchSupported, setTorchOn } = useBarcodeCamera({ formats, onScan, paused });

  useEffect(() => {
    onTorchSupportedChange?.(torchSupported);
  }, [torchSupported, onTorchSupportedChange]);

  useEffect(() => {
    if (torchSupported) void setTorchOn(torchOn);
  }, [torchOn, torchSupported, setTorchOn]);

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
    </div>
  );
}
