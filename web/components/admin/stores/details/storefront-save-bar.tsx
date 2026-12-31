"use client";

import { Button } from "@/components/ui/button";
import { changesLine } from "@/lib/admin/storefront-draft";

interface StorefrontSaveBarProps {
  changes: string[];
  valid: boolean;
  saving: boolean;
  onDiscard: () => void;
  onSave: () => void;
}

export function StorefrontSaveBar({ changes, valid, saving, onDiscard, onSave }: StorefrontSaveBarProps) {
  if (changes.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Unsaved storefront changes"
      className="sticky bottom-4 z-10 flex flex-col gap-3 rounded-3xl border border-indigo-200 bg-indigo-50/95 px-5 py-4 shadow-sm backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:border-indigo-900 dark:bg-indigo-950/95"
    >
      <div className="min-w-0">
        <p className="font-semibold text-slate-900 dark:text-white">{changesLine(changes)}</p>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {valid ? "Changes go live at the next rebuild." : "Fix the highlighted fields to save."}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:flex sm:shrink-0">
        <Button type="button" variant="outline" className="h-11" onClick={onDiscard} disabled={saving}>
          Discard
        </Button>
        <Button type="button" className="h-11" onClick={onSave} disabled={!valid || saving}>
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </div>
  );
}
