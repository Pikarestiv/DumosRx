"use client";

import { useState } from "react";
import { Lock, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePermissionGroups } from "@/lib/hooks/use-permission-groups";
import { useHasPermission, useOwnGrantScope, useOwnPermissionGroupId } from "@/lib/hooks/use-permissions";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { SETTINGS_CARD_SURFACE, WRAP_ROW, WRAP_ROW_TEXT } from "@/components/settings/shared/settings-card";
import { cn } from "@/lib/utils";
import { PermissionMatrix } from "./permission-matrix";
import { NewGroupDialog } from "./new-group-dialog";
import { RoleDetail } from "./role-detail";

export function RolesPanel() {
  const canManage = useHasPermission("manage_roles_permissions");
  const ownGroupId = useOwnPermissionGroupId();
  const grantScope = useOwnGrantScope();
  const { canCreateCustomPermissionGroups, withRestriction } = useFeatureGate();
  const { groups, setPermissions, createGroup, copyGroup, revertToDefault, deleteGroup } = usePermissionGroups();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const [dialog, setDialog] = useState<{ mode: "new" | "copy"; sourceId?: string } | null>(null);

  if (!canManage) {
    return <p className="text-sm text-muted-foreground">You don&apos;t have permission to manage roles.</p>;
  }

  const selected = groups.find((g) => g.id === selectedId) ?? groups[0];
  const gated = (fn: () => void) =>
    withRestriction(fn, { featureAllowed: canCreateCustomPermissionGroups, featureKey: "custom_permission_groups" });

  return (
    <div className="space-y-6">
      <div className={WRAP_ROW}>
        <p className={`${WRAP_ROW_TEXT} text-sm text-muted-foreground`}>What each kind of staff member can do. Roles apply across all branches.</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setComparing((value) => !value)}>
            {comparing ? "Back to one role" : "Compare all roles"}
          </Button>
          <Button onClick={gated(() => setDialog({ mode: "new" }))}>
            <Plus className="h-4 w-4" />
            New role
          </Button>
        </div>
      </div>

      {comparing ? (
        <PermissionMatrix />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <div className="grid gap-2 lg:hidden">
            <Label htmlFor="role-picker">Role</Label>
            <Select value={selected?.id ?? ""} onValueChange={setSelectedId}>
              <SelectTrigger id="role-picker" className="h-11 w-full bg-white text-base font-semibold dark:bg-slate-900">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {groups.map((group) => (
                  <SelectItem key={group.id} value={group.id}>
                    {group.name} · {group.is_default ? "Built-in" : "Custom"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <nav aria-label="Roles" className={cn(SETTINGS_CARD_SURFACE, "hidden h-fit p-2 lg:block")}>
            <div className="flex items-center justify-between rounded-xl px-3 py-2.5">
              <div>
                <p className="text-sm font-semibold">Store owner</p>
                <p className="text-xs text-muted-foreground">Full access</p>
              </div>
              <Lock className="h-4 w-4 text-muted-foreground" aria-label="Can't be changed" />
            </div>
            {groups.map((group) => (
              <button
                key={group.id}
                type="button"
                aria-current={group.id === selected?.id ? "true" : undefined}
                onClick={() => setSelectedId(group.id)}
                className={cn(
                  "block w-full cursor-pointer rounded-xl px-3 py-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800",
                  group.id === selected?.id && "bg-primary/10 text-primary hover:bg-primary/10 dark:hover:bg-primary/10",
                )}
              >
                <span className="block text-sm font-semibold">{group.name}</span>
                <span className="block text-xs text-muted-foreground">{group.is_default ? "Built-in" : "Custom"}</span>
              </button>
            ))}
          </nav>
          {selected && (
            <RoleDetail
              key={selected.id}
              group={selected}
              ownGroupId={ownGroupId}
              grantScope={grantScope}
              onSave={setPermissions}
              onDuplicate={(sourceId) => gated(() => setDialog({ mode: "copy", sourceId }))()}
              onReset={revertToDefault}
              onDelete={deleteGroup}
            />
          )}
        </div>
      )}

      {dialog && (
        <NewGroupDialog
          mode={dialog.mode}
          initialSourceId={dialog.sourceId}
          groups={groups}
          onClose={() => setDialog(null)}
          onCreateGroup={createGroup}
          onCopyGroup={copyGroup}
        />
      )}
    </div>
  );
}
