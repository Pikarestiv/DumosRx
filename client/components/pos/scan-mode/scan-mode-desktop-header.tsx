"use client";

import { ChevronLeft, ScanBarcode, Store as StoreIcon, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScannerReadyChip } from "./scanner-ready-chip";

interface ScanModeDesktopHeaderProps {
  storeName: string;
  onExit: () => void;
  soundOn: boolean;
  onToggleSound: () => void;
  scannerReady: boolean;
}

export function ScanModeDesktopHeader({
  storeName,
  onExit,
  soundOn,
  onToggleSound,
  scannerReady,
}: ScanModeDesktopHeaderProps) {
  return (
    <header className="hidden min-h-16 shrink-0 items-center gap-4 border-b border-border/50 bg-background px-6 py-3 text-foreground lg:flex">
      <Button
        variant="outline"
        size="icon"
        aria-label="Back to point of sale"
        onClick={onExit}
        className="h-10 w-10 rounded-xl border-border/50 text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="h-5 w-5" />
      </Button>
      <div className="flex flex-col gap-0.5">
        <p className="text-lg font-semibold leading-none tracking-tight">Point of sale</p>
        <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
          <StoreIcon className="h-3 w-3" aria-hidden="true" />
          <span className="max-w-[200px] truncate">{storeName}</span>
        </p>
      </div>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold text-primary">
        <ScanBarcode className="h-4 w-4" aria-hidden="true" />
        Scan mode
      </span>
      <div className="ml-auto flex items-center gap-3">
        {scannerReady && <ScannerReadyChip />}
        <Button
          variant="outline"
          size="icon"
          aria-label={soundOn ? "Turn scan sound off" : "Turn scan sound on"}
          aria-pressed={soundOn}
          onClick={onToggleSound}
          className="h-10 w-10 rounded-xl border-border/50 text-muted-foreground hover:text-foreground"
        >
          {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        </Button>
        <Button variant="outline" onClick={onExit} className="h-10 rounded-xl border-border/50">
          Exit scan mode
        </Button>
      </div>
    </header>
  );
}
