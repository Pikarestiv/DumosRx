"use client";

import { useState } from "react";
import { useIsFetching } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CATALOG_KEY } from "@/lib/hooks/use-admin-catalog";
import { CHOICE_FIELD_OPTIONS, catalogEditError, choiceOptions, fieldLabel, fieldsForTarget } from "@/lib/catalog-edit";
import type { CatalogTarget } from "@/lib/types/admin-catalog";
import { useCatalogActions } from "./use-catalog-actions";

interface EditDialogProps {
  target: CatalogTarget;
  id: string;
  title: string;
  initial: Record<string, string | null>;
  onClose: () => void;
}

interface FieldInputProps {
  field: string;
  value: string;
  error: string | null;
  onChange: (value: string) => void;
}

function FieldInput({ field, value, error, onChange }: FieldInputProps) {
  const label = fieldLabel(field);
  const inputId = `edit-${field}`;
  return (
    <div className="space-y-1">
      <Label htmlFor={inputId}>{label}</Label>
      {CHOICE_FIELD_OPTIONS.has(field) ? (
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger id={inputId} aria-label={label}>
            <SelectValue placeholder={`Choose ${label.toLowerCase()}`} />
          </SelectTrigger>
          <SelectContent>
            {choiceOptions(field, value).map((choice) => (
              <SelectItem key={choice} value={choice}>
                {choice}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input id={inputId} value={value} maxLength={255} aria-invalid={error !== null} onChange={(event) => onChange(event.target.value)} />
      )}
      {error && (
        <p role="alert" className="text-xs font-semibold text-amber-700 dark:text-amber-300">
          {error}
        </p>
      )}
    </div>
  );
}

export function EditDialog({ target, id, title, initial, onClose }: EditDialogProps) {
  const actions = useCatalogActions();
  const refreshing = useIsFetching({ queryKey: [CATALOG_KEY, "detail"] }) > 0;
  const fields = fieldsForTarget(target);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((field) => [field, initial[field] ?? ""])),
  );

  const changed = fields.filter((field) => (values[field] ?? "").trim() !== (initial[field] ?? ""));
  const errors = new Map(changed.map((field) => [field, catalogEditError(field, values[field] ?? "", initial[field] ?? "")]));
  const invalid = [...errors.values()].some((error) => error !== null);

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
            <FieldInput
              key={field}
              field={field}
              value={values[field] ?? ""}
              error={errors.get(field) ?? null}
              onChange={(value) => setValues((current) => ({ ...current, [field]: value }))}
            />
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={changed.length === 0 || invalid || actions.busy || refreshing} onClick={() => void save()}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
