"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useStore } from "@/lib/context/store-context";
import { useAuth } from "@/lib/context/auth-context";
import { FORM_SUGGESTIONS } from "@/lib/constants/suggestions";
import { SettingsCard } from "@/components/settings/shared/settings-card";
import { RowActions } from "@/components/settings/shared/row-actions";

export function parseCustomUnits(raw: string | null | undefined): string[] {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === "string") : [];
  } catch {
    return [];
  }
}

export function isNewUnit(unit: string, existing: string[]): boolean {
  const trimmed = unit.trim().toLowerCase();
  return trimmed !== "" && ![...FORM_SUGGESTIONS.common.units, ...existing].some((u) => u.toLowerCase() === trimmed);
}

// Store-specific selling/pack units, layered on top of the built-in suggestion list.
// Rationale: docs/CLIENT_COMMENTS.md#block-components-settings-store-product-units-card-tsx-L20
export function ProductUnitsCard() {
  const { storeProfile, updateStoreProfile } = useStore();
  const { isAdmin } = useAuth();
  const [newUnit, setNewUnit] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<string | null>(null);
  const customUnits = parseCustomUnits(storeProfile?.custom_units);

  const saveUnits = (units: string[]) => void updateStoreProfile({ custom_units: JSON.stringify(units) });

  const handleAdd = () => {
    if (newUnit === null || !isNewUnit(newUnit, customUnits)) return;
    saveUnits([...customUnits, newUnit.trim()]);
    setNewUnit(null);
  };

  return (
    <>
      <SettingsCard
        title="Your units"
        description="Selling or pack units for this branch, on top of the built-in list."
        action={
          isAdmin &&
          newUnit === null && (
            <Button onClick={() => setNewUnit("")}>
              <Plus className="h-4 w-4" />
              Add unit
            </Button>
          )
        }
      >
        {customUnits.length === 0 && newUnit === null && (
          <p className="px-5 py-5 text-sm text-muted-foreground sm:px-6">No units of your own yet.</p>
        )}
        {customUnits.map((unit) => (
          <div key={unit} className="flex items-center justify-between gap-3 px-5 py-3 sm:px-6">
            <span className="text-sm font-medium">{unit}</span>
            {isAdmin && <RowActions name={unit} menu={[{ label: "Delete", destructive: true, onSelect: () => setToDelete(unit) }]} />}
          </div>
        ))}
        {newUnit !== null && (
          <form
            className="flex flex-wrap items-center gap-2 px-5 py-3 sm:px-6"
            onSubmit={(event) => {
              event.preventDefault();
              handleAdd();
            }}
          >
            <Input
              autoFocus
              aria-label="New unit"
              placeholder="e.g. Carton, Roll, Sachet"
              value={newUnit}
              onChange={(e) => setNewUnit(e.target.value)}
              className="max-w-xs flex-1"
            />
            <Button type="button" variant="outline" onClick={() => setNewUnit(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!isNewUnit(newUnit, customUnits)}>
              Save
            </Button>
          </form>
        )}
      </SettingsCard>

      <SettingsCard title="Built-in units" description="Always available. You don't need to add these.">
        <div className="flex flex-wrap gap-1.5 px-5 py-5 sm:px-6">
          {FORM_SUGGESTIONS.common.units.map((unit) => (
            <span key={unit} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {unit}
            </span>
          ))}
        </div>
      </SettingsCard>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={`Delete ${toDelete ?? "this unit"}?`}
        description="Products that already use it keep it. It just stops being offered for new products."
        confirmLabel="Delete"
        onConfirm={() => saveUnits(customUnits.filter((u) => u !== toDelete))}
      />
    </>
  );
}
