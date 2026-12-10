"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingRow } from "@/components/settings/shared/settings-card";
import { useStore } from "@/lib/context/store-context";
import { useUnsavedEdit } from "@/lib/hooks/use-unsaved-edit";

export function isValidCommission(value: string) {
  if (value.trim() === "") return true;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 100;
}

export function ResellerCommissionRow() {
  const { storeProfile, updateStoreProfile } = useStore();
  const saved = (storeProfile?.reseller_commission_percentage ?? 0).toString();
  const [draft, setDraft] = useState<string | null>(null);
  const isEditing = draft !== null;
  useUnsavedEdit(isEditing && draft !== saved);

  const save = () => {
    if (draft === null || !isValidCommission(draft)) return;
    void updateStoreProfile({ reseller_commission_percentage: parseFloat(draft) || 0 });
    toast.success("Reseller commission saved");
    setDraft(null);
  };

  return (
    <SettingRow
      nested
      title="Reseller commission"
      titleId="reseller-commission-label"
      description="The share of a reseller's markup that is owed to them. Leave at 0 if you don't run reseller sales."
    >
      {isEditing ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <Input
            aria-labelledby="reseller-commission-label"
            type="number"
            inputMode="decimal"
            step="0.1"
            min="0"
            max="100"
            autoFocus
            value={draft}
            aria-invalid={!isValidCommission(draft)}
            onChange={(event) => setDraft(event.target.value)}
            className="w-24"
          />
          <span className="text-sm text-muted-foreground">%</span>
          <Button type="button" variant="outline" onClick={() => setDraft(null)}>
            Cancel
          </Button>
          <Button type="submit" disabled={!isValidCommission(draft) || draft === saved}>
            Save changes
          </Button>
        </form>
      ) : (
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium">{saved}%</span>
          <Button variant="outline" onClick={() => setDraft(saved)} aria-label="Edit reseller commission">
            <Pencil className="h-4 w-4" />
            Edit
          </Button>
        </div>
      )}
    </SettingRow>
  );
}
