import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { InfoRow, SectionCard } from "@/components/admin/stores/details/store-page-primitives";
import { StoreStatusChip } from "@/components/admin/stores/list/store-status-chip";
import { usePlatformRoleOptions } from "@/hooks/use-platform-role-options";
import { canChangeSignIn, isSelf, useUserPermissions, type OpenUserDialog } from "@/hooks/use-user-menu-items";
import { useUpdateUserProfileMutation } from "@/lib/api/admin-hooks-users";
import { userStoreSummary } from "@/lib/admin/user-row-format";
import { cn } from "@/lib/utils";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AdminUserDetail } from "@/lib/types/admin";
import { PanelHeader } from "./owner-panel-body";
import { roleLabel } from "./team-role";
import { UserContactCard } from "./user-contact-card";
import { PanelFooter, SignInToggleButton } from "./user-panel-footer";
import { UserPermissionOverridesForm } from "./user-permission-overrides-form";

function LooksAfterCard({ user }: { user: AdminUserDetail }) {
  if (!user.looks_after_stores) return null;
  return (
    <SectionCard title="Looks after">
      {user.looks_after_stores.length === 0 ? (
        <p className="px-5 py-4 text-slate-500 sm:px-6 dark:text-slate-400">No stores yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {user.looks_after_stores.map((store) => (
            <li key={store.id} className="flex min-h-14 items-center justify-between gap-3 px-5 py-3 sm:px-6">
              <span className="font-medium text-slate-900 dark:text-white">{store.name}</span>
              {store.status && <StoreStatusChip row={userStoreSummary(store)} />}
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

export function TeamMemberPanel({ user, onDialog }: { user: AdminUserDetail; onDialog: OpenUserDialog }) {
  const can = useUserPermissions();
  const options = usePlatformRoleOptions(can.isSuperAdmin);
  const update = useUpdateUserProfileMutation();
  const [role, setRole] = useState(user.role_slug ?? "");
  const [managing, setManaging] = useState(false);
  const self = isSelf(user, can);
  const changed = role !== (user.role_slug ?? "");

  const saveRole = () =>
    update.mutate(
      { id: user.id, payload: { role } },
      {
        onSuccess: () => toast.success(`${user.name} is now ${roleLabel(options, { ...user, role_slug: role }).toLowerCase()}`),
        onError: (error) => toast.error(error.message || "Could not save the role"),
      },
    );

  if (managing) {
    return (
      <div className="p-5 sm:p-8">
        <SheetTitle className="mb-4 pr-10 text-2xl font-bold text-slate-900 dark:text-white">{user.name}&apos;s permissions</SheetTitle>
        <SheetDescription className="sr-only">Grant or revoke single permissions on top of their role.</SheetDescription>
        <UserPermissionOverridesForm user={user} onCancel={() => setManaging(false)} onSaved={() => { toast.success("Permission overrides updated"); setManaging(false); }} />
      </div>
    );
  }

  return (
    <>
      <PanelHeader title={user.name} subtitle={`${roleLabel(options, user)}, added ${formatDateSafe(user.created_at, "dd/MM/yyyy", user.joinedAt ?? "")}`} user={user} />
      <div className="space-y-4 p-5 sm:p-8">
        <section aria-labelledby="team-role-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 id="team-role-heading" className="font-semibold text-slate-900 dark:text-white">Role</h2>
            {can.isSuperAdmin && !self && user.role_slug !== "super_admin" && (
              <Button variant="outline" className="h-11 rounded-xl" onClick={() => setManaging(true)}>
                <ShieldCheck className="h-4 w-4" aria-hidden />
                Manage permissions
              </Button>
            )}
          </div>
          {self && <p className="text-sm text-slate-500 dark:text-slate-400">You can't change your own role.</p>}
          <RadioGroup value={role} onValueChange={setRole} disabled={self || !can.isSuperAdmin} aria-label="Role">
            {options.map((option) => (
              <Label
                key={option.value}
                htmlFor={`team-role-${option.value}`}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 font-normal dark:border-slate-800 dark:bg-slate-900",
                  role === option.value && "border-indigo-500 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/40",
                )}
              >
                <RadioGroupItem id={`team-role-${option.value}`} value={option.value} className="mt-1" />
                <span className="space-y-1">
                  <span className="block font-semibold text-slate-900 dark:text-white">{option.label}</span>
                  <span className="block text-sm leading-relaxed text-slate-600 dark:text-slate-400">{option.description}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </section>
        <LooksAfterCard user={user} />
        <UserContactCard user={user} canEdit={can.isSuperAdmin}>
          <InfoRow label="Last signed in">{formatDateSafe(user.last_login_at, "dd/MM/yyyy HH:mm", "Never")}</InfoRow>
        </UserContactCard>
      </div>
      {can.isSuperAdmin && !self && (
        <PanelFooter>
          {canChangeSignIn(user, can) ? <SignInToggleButton user={user} onDialog={onDialog} /> : <span />}
          <Button className="h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700" disabled={!changed || update.isPending} onClick={saveRole}>
            Save role
          </Button>
        </PanelFooter>
      )}
    </>
  );
}
