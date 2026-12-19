"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SCAN_MODE_CARD } from "./scan-mode-styles";

interface ScanModeBarcodeInputProps {
  onSubmit: (code: string) => void;
}

export function ScanModeBarcodeInput({ onSubmit }: ScanModeBarcodeInputProps) {
  const inputId = useId();
  const [value, setValue] = useState("");

  const submit = () => {
    if (!value.trim()) return false;
    onSubmit(value);
    setValue("");
    return true;
  };

  return (
    <form
      aria-label="Barcode"
      className={`${SCAN_MODE_CARD} p-5`}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label htmlFor={inputId} className="text-sm font-semibold">
        Barcode
      </label>
      <div className="mt-2 flex gap-3">
        <Input
          id={inputId}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Tab" && !event.shiftKey && submit()) event.preventDefault();
          }}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          placeholder="Scan with a USB scanner, or type a code and press Enter"
          className="h-12 rounded-xl font-mono"
        />
        <Button type="submit" className="h-12 rounded-xl px-6">
          Add
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        A USB or Bluetooth scanner works anywhere on this screen. No need to click here first.
      </p>
    </form>
  );
}
