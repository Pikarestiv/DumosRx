"use client";

import { useEffect, useRef } from "react";
import { Volume2, VolumeX, X, Zap, ZapOff } from "lucide-react";

interface ScanModeHeaderProps {
  titleId: string;
  storeName: string;
  onClose: () => void;
  soundOn: boolean;
  onToggleSound: () => void;
  torchSupported: boolean;
  torchOn: boolean;
  onToggleTorch: () => void;
}

const ICON_BUTTON =
  "flex h-11 w-11 items-center justify-center rounded-full text-white/90 hover:bg-white/10 outline-none focus-visible:ring-2 focus-visible:ring-white/70 cursor-pointer";

export function ScanModeHeader({
  titleId,
  storeName,
  onClose,
  soundOn,
  onToggleSound,
  torchSupported,
  torchOn,
  onToggleTorch,
}: ScanModeHeaderProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => closeRef.current?.focus(), []);

  return (
    <header className="flex shrink-0 items-center gap-2 px-2 py-2">
      <button ref={closeRef} type="button" aria-label="Close scan mode" onClick={onClose} className={ICON_BUTTON}>
        <X className="h-6 w-6" />
      </button>
      <div className="min-w-0 flex-1 text-center">
        <h2 id={titleId} className="text-base font-semibold leading-tight">
          Scan items
        </h2>
        <p className="truncate text-xs text-white/60">{storeName}</p>
      </div>
      <button
        type="button"
        aria-label={soundOn ? "Turn scan sound off" : "Turn scan sound on"}
        aria-pressed={soundOn}
        onClick={onToggleSound}
        className={ICON_BUTTON}
      >
        {soundOn ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
      </button>
      {torchSupported ? (
        <button
          type="button"
          aria-label={torchOn ? "Turn torch off" : "Turn torch on"}
          aria-pressed={torchOn}
          onClick={onToggleTorch}
          className={ICON_BUTTON}
        >
          {torchOn ? <ZapOff className="h-5 w-5" /> : <Zap className="h-5 w-5" />}
        </button>
      ) : (
        <span className="h-11 w-11" aria-hidden="true" />
      )}
    </header>
  );
}
