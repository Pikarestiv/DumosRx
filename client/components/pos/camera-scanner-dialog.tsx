"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Flashlight, FlashlightOff, ShieldAlert } from "lucide-react";
import { ResponsiveModal } from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import { BarcodeCamera } from "@/components/scanner/barcode-camera";
import { SCAN_FORMATS_WITH_QR } from "@/lib/barcode/scan-decoder-config";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import type { CameraStatus } from "@/lib/hooks/use-barcode-camera";

interface CameraScannerDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onScanSuccess: (barcode: string) => void;
}

type ScanState = "prompt" | "requesting" | "starting" | "scanning" | "denied" | "error";

const CORNERS = [
  "top-0 left-0 border-t-4 border-l-4 rounded-tl-xl",
  "top-0 right-0 border-t-4 border-r-4 rounded-tr-xl",
  "bottom-0 left-0 border-b-4 border-l-4 rounded-bl-xl",
  "bottom-0 right-0 border-b-4 border-r-4 rounded-br-xl",
];

async function cameraPermissionState(): Promise<PermissionState | null> {
  try {
    const status = await navigator.permissions?.query({ name: "camera" as PermissionName });
    return status?.state ?? null;
  } catch {
    return null;
  }
}

function rememberCameraAllowed(allowed: boolean) {
  try {
    if (allowed) localStorage.setItem(STORAGE_KEYS.cameraScannerAllowed, "1");
    else localStorage.removeItem(STORAGE_KEYS.cameraScannerAllowed);
  } catch {}
}

function cameraWasAllowedBefore(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.cameraScannerAllowed) === "1";
  } catch {
    return false;
  }
}

function Overlay({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 px-6 text-center bg-card ${className}`}>
      {children}
    </div>
  );
}

export function CameraScannerDialog({ isOpen, onClose, onScanSuccess }: CameraScannerDialogProps) {
  const [state, setState] = useState<ScanState>(() => (isOpen && cameraWasAllowedBefore() ? "starting" : "prompt"));
  const [cameraOn, setCameraOn] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const readRef = useRef(false);

  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    setCameraOn(false);
    setTorchOn(false);
    setTorchSupported(false);
    setState(isOpen && cameraWasAllowedBefore() ? "starting" : "prompt");
  }

  const start = useCallback((permissionKnown: boolean) => {
    readRef.current = false;
    setState(permissionKnown ? "starting" : "requesting");
    setAttempt((n) => n + 1);
    setCameraOn(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void cameraPermissionState().then((permission) => {
      if (cancelled) return;
      const remembered = permission === null && cameraWasAllowedBefore();
      if (permission === "granted" || remembered) start(true);
      else setState(permission === "denied" ? "denied" : "prompt");
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, start]);

  const handleStatus = useCallback((status: CameraStatus) => {
    if (status === "starting") return;
    if (status === "running") {
      rememberCameraAllowed(true);
      setState("scanning");
      return;
    }
    if (status === "denied") rememberCameraAllowed(false);
    setState(status === "denied" ? "denied" : "error");
    setCameraOn(false);
  }, []);

  const handleScan = (code: string) => {
    if (readRef.current) return;
    readRef.current = true;
    setCameraOn(false);
    onScanSuccess(code);
    onClose();
  };

  const torchButton = torchSupported ? (
    <button
      type="button"
      aria-label={torchOn ? "Turn torch off" : "Turn torch on"}
      aria-pressed={torchOn}
      onClick={() => setTorchOn((on) => !on)}
      className="flex items-center justify-center h-10 w-10 rounded-full bg-black/60 text-white backdrop-blur-sm hover:bg-black/70 transition-colors"
    >
      {torchOn ? <FlashlightOff className="h-5 w-5" /> : <Flashlight className="h-5 w-5" />}
    </button>
  ) : null;

  return (
    <ResponsiveModal
      open={isOpen}
      onOpenChange={(open) => !open && onClose()}
      title="Scan Barcode"
      description={
        state === "scanning" ? "Align the barcode within the frame." : "Point your camera at a product's barcode to scan it."
      }
      className="sm:max-w-md"
    >
      <div className="relative w-full min-h-[320px] overflow-hidden rounded-2xl bg-black">
        {isOpen && cameraOn && (
          <BarcodeCamera
            key={attempt}
            onScan={handleScan}
            formats={SCAN_FORMATS_WITH_QR}
            onStatusChange={handleStatus}
            torchOn={torchOn}
            onTorchSupportedChange={setTorchSupported}
            allowSwitch
            controls={torchButton}
            className="absolute inset-0"
          >
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="relative w-[260px] h-[160px]">
                <div className="absolute inset-0 rounded-xl ring-[999px] ring-black/50" />
                <div className="absolute inset-0 rounded-xl border-2 border-white/80" />
                {CORNERS.map((cls) => (
                  <div key={cls} className={`absolute w-7 h-7 border-primary ${cls}`} />
                ))}
                <div className="absolute inset-x-0 top-0 h-0.5 bg-primary shadow-[0_0_8px_2px] shadow-primary animate-scan-line motion-reduce:hidden" />
              </div>
            </div>
          </BarcodeCamera>
        )}

        {state === "prompt" && (
          <Overlay className="gap-4">
            <div className="flex items-center justify-center h-14 w-14 rounded-full bg-primary/10">
              <Camera className="h-7 w-7 text-primary" />
            </div>
            <div>
              <p className="font-semibold">Camera access needed</p>
              <p className="text-sm text-muted-foreground mt-1">
                We only use your camera to scan barcodes; nothing is recorded or stored.
              </p>
            </div>
            <Button onClick={() => start(false)}>Enable Camera</Button>
          </Overlay>
        )}

        {(state === "starting" || state === "requesting") && (
          <Overlay>
            <div className="h-8 w-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
            <p className="text-sm text-muted-foreground">
              {state === "starting" ? "Starting camera..." : "Waiting for camera permission..."}
            </p>
          </Overlay>
        )}

        {(state === "denied" || state === "error") && (
          <Overlay className="gap-4">
            <div className="flex items-center justify-center h-14 w-14 rounded-full bg-destructive/10">
              <ShieldAlert className="h-7 w-7 text-destructive" />
            </div>
            <div>
              <p className="font-semibold">{state === "denied" ? "Camera access denied" : "Couldn't start the camera"}</p>
              <p className="text-sm text-muted-foreground mt-1">
                {state === "denied"
                  ? "Enable camera access for this app in your device Settings, then try again."
                  : "Something went wrong starting the camera. Please try again."}
              </p>
            </div>
            <Button variant="outline" onClick={() => start(false)}>
              Try Again
            </Button>
          </Overlay>
        )}
      </div>
    </ResponsiveModal>
  );
}
