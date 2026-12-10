"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Crown, Layers, Smartphone, Store } from "lucide-react";
import { cn } from "@/lib/utils";

const SAVED_FLASH_MS = 2000;

export function useSavedFlash() {
  const [showSaved, setShowSaved] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const flashSaved = useCallback(() => {
    setShowSaved(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShowSaved(false), SAVED_FLASH_MS);
  }, []);
  return { showSaved, flashSaved };
}

export function SavedPill({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span
      role="status"
      className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-sm text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
    >
      <Check className="h-3.5 w-3.5" />
      Saved
    </span>
  );
}

const SCOPES = {
  device: { label: "This device only", icon: Smartphone },
  "this-device": { label: "This device", icon: Smartphone },
  billing: { label: "Owner and billing access", icon: Crown },
  "all-branches": { label: "All branches", icon: Layers },
  branch: { label: "Every device at this branch", icon: Store },
  "this-branch": { label: "This branch only", icon: Store },
} as const;

export type SettingScope = keyof typeof SCOPES;

export function ScopeChip({ scope }: { scope: SettingScope }) {
  const { label, icon: Icon } = SCOPES[scope];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300">
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {label}
    </span>
  );
}

interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: T;
  onChange: (value: T) => void;
  options: SegmentOption<T>[];
  ariaLabel: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "min-h-9 cursor-pointer rounded-lg px-3.5 text-sm font-medium transition-colors",
              selected
                ? "bg-white text-foreground shadow-sm dark:bg-slate-950"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
