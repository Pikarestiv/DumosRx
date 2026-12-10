import { Key, KeyRound, Users, Shield } from "lucide-react";
import { TableCell, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { formatDateToDDMMYYYY } from "@/lib/utils/date-utils";
import { checkIsAdmin } from "@/lib/context/auth-context";
import { RowActions, type RowMenuItem } from "@/components/settings/shared/row-actions";
import type { StaffListItem } from "@/lib/types/user";

interface StaffMenuHandlers {
  onEdit: (user: StaffListItem) => void;
  onDeactivate: (user: StaffListItem) => void;
  onReactivate: (id: string) => void;
  onDelete: (user: StaffListItem) => void;
}

/** Every staff action in words; none for the owner, who edits themselves in My profile. */
export function staffRowMenu(user: StaffListItem, isMainAccount: boolean, handlers: StaffMenuHandlers): RowMenuItem[] {
  if (user.role === "store_owner" || user.id === "default-admin") return [];
  const menu: RowMenuItem[] = [
    { label: "Edit", onSelect: () => handlers.onEdit(user) },
    user.is_active === 0
      ? { label: "Turn sign-in back on", onSelect: () => handlers.onReactivate(user.id) }
      : { label: "Disable sign-in", onSelect: () => handlers.onDeactivate(user) },
  ];
  if (!isMainAccount) menu.push({ label: "Delete", destructive: true, onSelect: () => handlers.onDelete(user) });
  return menu;
}

export function staffRoleLabel(user: Pick<StaffListItem, "role" | "permission_group_name">): string {
  return user.permission_group_name || user.role?.replace("_", " ") || "Staff";
}

export function NoStaffFoundRow({
  isAdmin,
  onAddStaff,
}: {
  isAdmin: boolean;
  onAddStaff?: () => void;
}) {
  return (
    <TableRow>
      <TableCell colSpan={5} className="h-24">
        <EmptyState
          icon={Users}
          title="No staff members found"
          action={
            isAdmin && onAddStaff
              ? { label: "Add staff", onClick: onAddStaff }
              : undefined
          }
        />
      </TableCell>
    </TableRow>
  );
}

export function PinBadge({ hasPin }: { hasPin: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${
        hasPin
          ? "text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30"
          : "text-amber-600 bg-amber-50 dark:bg-amber-900/30"
      }`}
    >
      {hasPin ? <Key className="w-2.5 h-2.5" /> : <KeyRound className="w-2.5 h-2.5" />}
      {hasPin ? "PIN set" : "No PIN"}
    </span>
  );
}

export function StaffListMobileCard({
  user,
  isMainAccount,
  menu,
}: {
  user: StaffListItem;
  isMainAccount: boolean;
  menu: RowMenuItem[];
}) {
  return (
    <div
      key={user.id}
      className={
        isMainAccount
          ? "p-4 space-y-2 bg-indigo-50/50 dark:bg-indigo-900/10"
          : "p-4 space-y-2"
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 shrink-0 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xs">
            {user.first_name?.charAt(0).toUpperCase() || "U"}
          </div>
          <div className="min-w-0">
            <div className="font-medium truncate">
              {`${user.first_name || ""} ${user.last_name || ""}`.trim()}
            </div>
            <div className="font-mono text-xs text-muted-foreground truncate">
              {user.username}
            </div>
          </div>
        </div>
        {menu.length > 0 && (
          <RowActions name={`${user.first_name || ""} ${user.last_name || ""}`.trim() || user.username || "staff member"} menu={menu} />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {isMainAccount && (
          <Badge className="h-5 px-1.5 text-[10px] bg-primary">
            Main account
          </Badge>
        )}
        <Badge
          variant={checkIsAdmin(user.role) ? "default" : "secondary"}
          className={user.permission_group_name ? undefined : "capitalize"}
        >
          {checkIsAdmin(user.role) && <Shield className="w-3 h-3" />}
          {staffRoleLabel(user)}
        </Badge>
        <Badge
          variant="outline"
          className={
            user.is_active === 0
              ? "bg-slate-50 text-slate-500 border-slate-200"
              : "bg-green-50 text-green-700 border-green-200"
          }
        >
          {user.is_active === 0 ? "Disabled" : "Active"}
        </Badge>
        <PinBadge hasPin={user.has_pin === 1} />
      </div>

      <div className="text-xs text-muted-foreground">
        Created:{" "}
        {user.created_at ? formatDateToDDMMYYYY(user.created_at) : "N/A"}
      </div>
    </div>
  );
}
