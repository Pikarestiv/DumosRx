"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PERMISSION_CATALOG } from "@/lib/constants/permissions";
import { canGrantPermission, isGroupEditable, type PermissionGrantScope } from "@/lib/permissions/grant-scope";
import { useUnsavedEdit } from "@/lib/hooks/use-unsaved-edit";
import type { PermissionGroupRow } from "@/lib/hooks/use-permission-groups";
import { SETTINGS_CARD_SURFACE, WRAP_ROW, WRAP_ROW_TEXT } from "@/components/settings/shared/settings-card";
import { RowActions, type RowMenuItem } from "@/components/settings/shared/row-actions";
import { cn } from "@/lib/utils";
import { RolePermissionGroups } from "./role-permission-groups";

const SELF_LOCKOUT_KEY = "manage_roles_permissions";
export const ROLE_CHANGE_NOTE = "Changes reach each person's device the next time it syncs.";

interface RoleDetailProps {
  group: PermissionGroupRow;
  ownGroupId: string | null;
  grantScope: PermissionGrantScope;
  onSave: (groupId: string, permissions: string[]) => Promise<void>;
  onDuplicate: (groupId: string) => void;
  onReset: (groupId: string) => Promise<void>;
  onDelete: (groupId: string) => Promise<void>;
}

export function RoleDetail({ group, ownGroupId, grantScope, onSave, onDuplicate, onReset, onDelete }: RoleDetailProps) {
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const [confirm, setConfirm] = useState<"reset" | "delete" | null>(null);
  const saved = new Set(group.permissions);
  const isEditing = draft !== null;
  const isDirty = isEditing && (draft.size !== saved.size || [...draft].some((key) => !saved.has(key)));
  useUnsavedEdit(isDirty);

  const editable = isGroupEditable(grantScope, group.permissions);
  const isLocked = (key: string) =>
    !canGrantPermission(grantScope, key) || (key === SELF_LOCKOUT_KEY && group.id === ownGroupId && saved.has(key));
  const allowedCount = PERMISSION_CATALOG.filter((entry) => saved.has(entry.key)).length;

  const menu: RowMenuItem[] = [{ label: "Duplicate", onSelect: () => onDuplicate(group.id) }];
  if (group.is_default) menu.push({ label: "Reset to default", onSelect: () => setConfirm("reset") });
  else menu.push({ label: "Delete", destructive: true, onSelect: () => setConfirm("delete") });

  return (
    <section aria-label={group.name} className={cn(SETTINGS_CARD_SURFACE, "min-w-0 overflow-hidden", isEditing && "border-primary ring-1 ring-primary")}>
      <div className={`${WRAP_ROW} items-start border-b border-slate-100 px-5 py-5 sm:px-6 dark:border-slate-800`}>
        <div className={WRAP_ROW_TEXT}>
          <h2 className="text-lg font-semibold">{group.name}</h2>
          <p className="text-sm text-muted-foreground">
            {group.is_default ? "Built-in" : "Custom"} · {allowedCount} of {PERMISSION_CATALOG.length} permissions allowed
          </p>
        </div>
        {!isEditing && (
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              disabled={!editable}
              title={editable ? undefined : "This role has permissions you don't hold yourself, so only the store owner can change it."}
              onClick={() => setDraft(new Set(group.permissions))}
            >
              <Pencil className="h-4 w-4" />
              Edit permissions
            </Button>
            <RowActions name={group.name} menu={menu} />
          </div>
        )}
      </div>

      <RolePermissionGroups
        granted={draft ?? saved}
        isEditing={isEditing}
        isLocked={isLocked}
        onToggle={(key, allowed) =>
          setDraft((current) => {
            const next = new Set(current ?? group.permissions);
            if (allowed) next.add(key);
            else next.delete(key);
            return next;
          })
        }
      />

      {isEditing && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 sm:px-6 dark:border-slate-800">
          <p className="text-sm text-muted-foreground">{ROLE_CHANGE_NOTE}</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button
              disabled={!isDirty}
              onClick={() => {
                if (!draft) return;
                onSave(group.id, Array.from(draft))
                  .then(() => {
                    toast.success(`${group.name} saved`);
                    setDraft(null);
                  })
                  .catch((error: unknown) => {
                    toast.error(error instanceof Error ? error.message : "Couldn't save this role");
                  });
              }}
            >
              Save changes
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm === "reset" ? `Reset ${group.name} to default?` : `Delete ${group.name}?`}
        description={
          confirm === "reset"
            ? "Its permissions go back to the built-in set. Your changes to this role are lost."
            : "Staff with this role must be moved to another role first."
        }
        confirmLabel={confirm === "reset" ? "Reset" : "Delete"}
        variant={confirm === "delete" ? "destructive" : "default"}
        onConfirm={async () => {
          try {
            if (confirm === "reset") await onReset(group.id);
            else await onDelete(group.id);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Couldn't change this role");
          }
        }}
      />
    </section>
  );
}
