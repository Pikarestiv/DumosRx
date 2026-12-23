"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CHOICE_FIELD_OPTIONS, fieldLabel, fieldsForTarget } from "@/lib/catalog-edit";
import type { CatalogTarget } from "@/lib/types/admin-catalog";
import { useCatalogActions } from "./use-catalog-actions";

interface EditDialogProps {
  target: CatalogTarget;
  id: string;
  title: string;
  initial: Record<string, string | null>;
  onClose: () => void;
}

function FieldInput({ field, value, onChange }: { field: string; value: string; onChange: (value: string) => void }) {
  const options = CHOICE_FIELD_OPTIONS.get(field);
  const label = fieldLabel(field);
  if (!options) {
    return (
      <div className="space-y-1">
        <Label htmlFor={`edit-${field}`}>{label}</Label>
        <Input id={`edit-${field}`} value={value} maxLength={255} onChange={(event) => onChange(event.target.value)} />
      </div>
    );
  }
  const choices = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <div className="space-y-1">
      <Label htmlFor={`edit-${field}`}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={`edit-${field}`} aria-label={label}>
          <SelectValue placeholder={`Choose ${label.toLowerCase()}`} />
        </SelectTrigger>
        <SelectContent>
          {choices.map((choice) => (
            <SelectItem key={choice} value={choice}>
              {choice}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function EditDialog({ target, id, title, initial, onClose }: EditDialogProps) {
  const actions = useCatalogActions();
  const fields = fieldsForTarget(target);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((field) => [field, initial[field] ?? ""])),
  );

  const changed = fields.filter((field) => (values[field] ?? "").trim() !== (initial[field] ?? "") && (values[field] ?? "").trim() !== "");

  const save = async () => {
    for (const field of changed) {
      const saved = await actions.override({ target, id, field, value: (values[field] ?? "").trim() });
      if (!saved) return;
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="bg-background/95 backdrop-blur-sm border shadow-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Saved changes are recorded as You and take priority over other sources.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {fields.map((field) => (
            <FieldInput key={field} field={field} value={values[field] ?? ""} onChange={(value) => setValues((current) => ({ ...current, [field]: value }))} />
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={changed.length === 0 || actions.busy} onClick={() => void save()}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
