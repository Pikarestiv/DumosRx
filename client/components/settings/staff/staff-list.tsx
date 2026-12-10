import { useMemo } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RowActions, type RowMenuItem } from "@/components/settings/shared/row-actions";
import { formatDateToDDMMYYYY } from "@/lib/utils/date-utils";
import { Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/context/auth-context";
import { EmptyState } from "@/components/ui/empty-state";
import type { StaffListItem } from "@/lib/types/user";
import { useMediaQuery } from "@/hooks/use-media-query";
import { NoStaffFoundRow, PinBadge, StaffListMobileCard, staffRoleLabel } from "./staff-list-parts";

interface StaffListProps {
  users: StaffListItem[];
  isLoading: boolean;
  onEdit: (user: StaffListItem) => void;
  onDelete: (id: string, name: string) => void;
  onDeactivate?: (id: string, name: string) => void;
  onReactivate: (id: string) => void;
  onAddStaff?: () => void;
  branchName?: (storeId: string | null | undefined) => string | undefined;
}

export function StaffList({
  users,
  isLoading,
  onEdit,
  onDelete,
  onDeactivate,
  onReactivate,
  onAddStaff,
  branchName,
}: StaffListProps) {
  const { isAdmin } = useAuth();
  const handleEditClick = (user: StaffListItem) => {
    if (user.id === "default-admin" || user.username === "admin") {
      toast.error("Default admin cannot be edited");
      return;
    }
    onEdit(user);
  };

  const handleDeactivateClick = (user: StaffListItem) => {
    if (user.id === "default-admin" || user.username === "admin") {
      toast.error("Default admin cannot be deactivated");
      return;
    }
    const name = `${user.first_name || ""} ${user.last_name || ""}`.trim();
    if (onDeactivate) {
      onDeactivate(user.id, name);
    } else {
      onDelete(user.id, name);
    }
  };

  const handleDeleteClick = (user: StaffListItem) => {
    if (user.id === "default-admin" || user.username === "admin") {
      toast.error("Default admin cannot be deleted");
      return;
    }
    const name = `${user.first_name || ""} ${user.last_name || ""}`.trim();
    onDelete(user.id, name);
  };

  const sortedUsers = useMemo(
    () =>
      [...users].sort((a, b) => {
        const isAMain = !a.store_id || a.role === "admin";
        const isBMain = !b.store_id || b.role === "admin";
        if (isAMain && !isBMain) return -1;
        if (!isAMain && isBMain) return 1;
        return 0;
      }),
    [users],
  );

  const isEmpty = !isLoading && users.length === 0;
  // Conditional, not just CSS-hidden: both the table and the stacked-card
  // list used to be mounted for every staff member. The sm:/hidden classes
  // stay as the first-frame guard, since useMediaQuery starts at false and
  // corrects itself after mount.
  const isDesktop = useMediaQuery("(min-width: 640px)");

  return (
    <>
      {/* Desktop: real table, horizontally scrollable if content ever
          demands more than the column widths naturally settle at. */}
      {isDesktop && (
        <div className="hidden sm:block overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Added</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!!isLoading && (
                <TableRow>
                  <TableCell colSpan={5} className="h-24 text-center">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" />
                  </TableCell>
                </TableRow>
              )}
              {isEmpty && (
                <NoStaffFoundRow isAdmin={isAdmin} onAddStaff={onAddStaff} />
              )}
              {!isEmpty &&
                sortedUsers.map((user) => {
                  const isMainAccount = !user.store_id || user.role === "admin";
                  const isOwner = user.role === "store_owner";
                  const label = `${user.first_name || ""} ${user.last_name || ""}`.trim() || user.username || "staff member";
                  const menu: RowMenuItem[] = [
                    user.is_active === 0
                      ? { label: "Turn sign-in back on", onSelect: () => onReactivate(user.id) }
                      : { label: "Disable sign-in", onSelect: () => handleDeactivateClick(user) },
                  ];
                  if (!isMainAccount) menu.push({ label: "Delete", destructive: true, onSelect: () => handleDeleteClick(user) });
                  return (
                    <TableRow key={user.id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                            {user.first_name?.charAt(0).toUpperCase() || "U"}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium">{label}</span>
                              {isOwner && <span className="text-xs font-medium text-primary">Owner</span>}
                              {user.is_active === 0 && (
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  Disabled
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                              <span className="font-mono">{user.username}</span>
                              <PinBadge hasPin={user.has_pin === 1} />
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {staffRoleLabel(user)}
                        </span>
                      </TableCell>
                      <TableCell className="text-sm">{branchName?.(user.store_id) ?? (user.store_id ? "This branch" : "All branches")}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {user.created_at ? formatDateToDDMMYYYY(user.created_at) : "N/A"}
                      </TableCell>
                      <TableCell className="text-right">
                        {user.id !== "default-admin" && (
                          <div className="flex justify-end">
                            <RowActions name={label} onEdit={() => handleEditClick(user)} menu={isOwner ? [] : menu} />
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Mobile: rows become stacked cards instead of a cramped table,
          matching the pattern used by the product catalog list. */}
      {!isDesktop && (
        <div className="sm:hidden divide-y divide-border">
          {!!isLoading && (
            <div className="h-24 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          )}
          {isEmpty && (
            <EmptyState
              icon={Users}
              title="No staff members found"
              className="py-6"
              action={
                isAdmin && onAddStaff
                  ? { label: "Add staff", onClick: onAddStaff }
                  : undefined
              }
            />
          )}
          {!isEmpty &&
            sortedUsers.map((user) => (
              <StaffListMobileCard
                key={user.id}
                user={user}
                isMainAccount={!user.store_id || user.role === "admin"}
                onEdit={handleEditClick}
                onDeactivate={handleDeactivateClick}
                onReactivate={onReactivate}
                onDelete={handleDeleteClick}
              />
            ))}
        </div>
      )}
    </>
  );
}
