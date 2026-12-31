"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ColourMode } from "@/lib/admin/storefront-draft";
import { ACCENT_SWATCHES, isHexColour, readableForeground } from "@/lib/storefront-accent";
import type { StorefrontPreset } from "@/lib/storefront-presets";
import { STOREFRONT_THEMES } from "@/lib/storefront-themes";
import { cn } from "@/lib/utils";

interface StorefrontColourRowProps {
  mode: ColourMode;
  planLabel: string;
  preset: StorefrontPreset;
  theme: string;
  accent: string;
  editable: boolean;
  onTheme: (theme: string) => void;
  onAccent: (accent: string) => void;
}

const SWATCH = "h-11 w-11 rounded-full border border-slate-200 dark:border-slate-700";
const PICKED = "ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900";

export function StorefrontColourRow({ mode, planLabel, preset, theme, accent, editable, onTheme, onAccent }: StorefrontColourRowProps) {
  if (mode === "own") {
    return <p className="text-sm text-slate-500 dark:text-slate-400">This style uses its own colour. {planLabel} doesn&apos;t include a colour of your own.</p>;
  }

  if (mode === "classic") {
    const choices = [
      { id: preset.id, label: preset.label, colour: preset.accent },
      ...STOREFRONT_THEMES.filter((option) => !option.preset).map((option) => ({ id: option.id, label: option.label, colour: option.light.primary })),
    ];
    return (
      <div role="group" aria-label="Colour" className="flex flex-wrap items-center gap-2">
        {choices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            disabled={!editable}
            aria-label={`${choice.label} colour`}
            aria-pressed={theme === choice.id}
            onClick={() => onTheme(choice.id)}
            className={cn(SWATCH, theme === choice.id && PICKED)}
            style={{ backgroundColor: choice.colour }}
          />
        ))}
      </div>
    );
  }

  const upper = accent.toUpperCase();
  const valid = accent === "" || isHexColour(accent);
  const contrast = isHexColour(accent) ? readableForeground(accent, preset.ink) : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {ACCENT_SWATCHES.map((swatch, index) => (
          <button
            key={swatch}
            type="button"
            disabled={!editable}
            aria-label={`Colour ${index + 1} of ${ACCENT_SWATCHES.length}, ${swatch}`}
            aria-pressed={upper === swatch}
            onClick={() => onAccent(swatch)}
            className={cn(SWATCH, upper === swatch && PICKED)}
            style={{ backgroundColor: swatch }}
          />
        ))}
        <Input
          aria-label="Colour code"
          value={accent}
          disabled={!editable}
          placeholder={preset.accent}
          aria-invalid={!valid}
          onChange={(event) => onAccent(event.target.value.trim())}
          className="h-11 w-32 font-mono text-sm"
        />
        {accent !== "" && editable ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => onAccent("")}>
            Use the style&apos;s colour
          </Button>
        ) : null}
      </div>
      {!valid ? <p className="text-xs text-destructive">Use a six-digit hex colour such as #F2B705.</p> : null}
      {contrast && !contrast.readable ? (
        <p role="alert" className="text-xs font-medium text-amber-700 dark:text-amber-400">
          Neither white nor dark text is easy to read on this colour ({contrast.contrast.toFixed(1)}:1, 4.5:1 needed). Buttons will be hard to read.
        </p>
      ) : null}
    </div>
  );
}
