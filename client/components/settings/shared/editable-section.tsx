"use client";

import type { ReactNode } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUnsavedEdit } from "@/lib/hooks/use-unsaved-edit";
import { cn } from "@/lib/utils";
import { SECTION_DIVIDER, SETTINGS_CARD_SURFACE, SettingsCardHeader } from "./settings-card";

interface EditableSectionProps {
  title: string;
  description?: ReactNode;
  chip?: ReactNode;
  editLabel?: string;
  isEditing: boolean;
  isDirty: boolean;
  canSave?: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  view: ReactNode;
  form: ReactNode;
}

export function EditableSection({
  title,
  description,
  chip,
  editLabel = "Edit",
  isEditing,
  isDirty,
  canSave = true,
  onEdit,
  onCancel,
  onSave,
  view,
  form,
}: EditableSectionProps) {
  useUnsavedEdit(isEditing && isDirty);

  return (
    <section
      aria-label={title}
      className={cn(SETTINGS_CARD_SURFACE, "overflow-hidden", isEditing && "border-primary ring-1 ring-primary dark:border-primary")}
    >
      <SettingsCardHeader
        title={title}
        description={description}
        chip={chip}
        action={
          !isEditing && (
            <Button variant="outline" onClick={onEdit} aria-label={`${editLabel}: ${title}`}>
              <Pencil className="h-4 w-4" />
              {editLabel}
            </Button>
          )
        }
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (isEditing && canSave) onSave();
        }}
      >
        <div className="px-5 py-5 sm:px-6">{isEditing ? form : view}</div>
        {isEditing && (
          <div className={cn("flex justify-end gap-2 border-t px-5 py-4 sm:px-6", SECTION_DIVIDER)}>
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSave || !isDirty}>
              Save changes
            </Button>
          </div>
        )}
      </form>
    </section>
  );
}

export function ReadOnlyField({ label, value, mono }: { label: string; value?: ReactNode; mono?: boolean }) {
  const empty = value === undefined || value === null || value === "";
  return (
    <div className="min-w-0">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={cn("mt-1 break-words text-sm font-medium", empty && "font-normal text-muted-foreground", mono && !empty && "font-mono")}>
        {empty ? "Not set" : value}
      </p>
    </div>
  );
}
