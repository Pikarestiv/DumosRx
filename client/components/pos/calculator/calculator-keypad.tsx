"use client";

import { Delete } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CalcKey } from "@/lib/pos/calculator/calculator-input";

type KeyTone = "number" | "operator" | "equals" | "clear" | "plain";

const KEYS: { key: CalcKey; label: string; tone: KeyTone }[] = [
  { key: "AC", label: "All clear", tone: "clear" },
  { key: "⌫", label: "Backspace", tone: "plain" },
  { key: "%", label: "Percent", tone: "operator" },
  { key: "÷", label: "Divide", tone: "operator" },
  { key: "7", label: "7", tone: "number" },
  { key: "8", label: "8", tone: "number" },
  { key: "9", label: "9", tone: "number" },
  { key: "×", label: "Multiply", tone: "operator" },
  { key: "4", label: "4", tone: "number" },
  { key: "5", label: "5", tone: "number" },
  { key: "6", label: "6", tone: "number" },
  { key: "-", label: "Minus", tone: "operator" },
  { key: "1", label: "1", tone: "number" },
  { key: "2", label: "2", tone: "number" },
  { key: "3", label: "3", tone: "number" },
  { key: "+", label: "Plus", tone: "operator" },
  { key: "0", label: "0", tone: "number" },
  { key: "00", label: "Double zero", tone: "number" },
  { key: ".", label: "Decimal point", tone: "number" },
  { key: "=", label: "Equals", tone: "equals" },
];

const TONE_CLASSES: Record<KeyTone, string> = {
  number: "bg-muted text-foreground hover:bg-muted/70 dark:bg-slate-800 dark:hover:bg-slate-700",
  operator: "bg-primary/10 text-primary hover:bg-primary/15 dark:bg-primary/20 dark:hover:bg-primary/25",
  equals: "bg-primary text-primary-foreground hover:bg-primary/90",
  clear: "border border-border bg-background text-destructive hover:bg-destructive/5",
  plain: "border border-border bg-background text-foreground hover:bg-muted/60",
};

export function CalculatorKeypad({ onPress, compact }: { onPress: (key: CalcKey) => void; compact: boolean }) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {KEYS.map(({ key, label, tone }) => (
        <button
          key={key}
          type="button"
          aria-label={label}
          onClick={() => onPress(key)}
          className={cn(
            "flex items-center justify-center rounded-xl text-xl font-medium tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring select-none",
            compact ? "h-12" : "h-14",
            TONE_CLASSES[tone],
          )}
        >
          {key === "⌫" ? <Delete className="h-5 w-5" /> : key === "-" ? "−" : key}
        </button>
      ))}
    </div>
  );
}
