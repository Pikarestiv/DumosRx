"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { SETTINGS_CARD_SURFACE, WRAP_ROW, WRAP_ROW_TEXT } from "@/components/settings/shared/settings-card";
import { SearchInput } from "@/components/ui/search-input";
import { FilterPill } from "@/components/ui/filter-pill";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { useUsers, useDeletedUsers, useMutateUser } from "@/lib/hooks/queries/use-users";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useStore } from "@/lib/context/store-context";
import { queryKeys } from "@/lib/query-keys";
import { getStaffCount } from "@/lib/db/queries/auth";
import type { StaffListItem } from "@/lib/types/user";
import { buildStaffCsv } from "@/lib/utils/export-staff-csv";
import { genericFuzzySearch } from "@/lib/utils/search";
import { STAFF_ROLES } from "@/lib/constants/roles";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

import { StaffList } from "./staff/staff-list";
import { DeletedStaffList } from "./staff/deleted-staff-list";
import { StaffFormDialog } from "./staff/staff-form-dialog";
import { StaffDeactivateDialog } from "./staff/staff-deactivate-dialog";
import { StaffDeleteDialog } from "./staff/staff-delete-dialog";
import { StaffActivitiesTab } from "./staff/staff-activities-tab";

export function StaffManagement() {
  const { activeStoreId, availableStores } = useStore();
  const { maxStaffAccounts, getUpgradeMessage, withRestriction } =
    useFeatureGate();
  const [activeTab, setActiveTab] = useState<string>("management");
  // Follows the header's switcher, including a switch after mount;
  // "All Stores" stays available as a choice.
  const [selectedStore, setSelectedStore] = useState<string>(
    activeStoreId || "all",
  );
  const [lastActiveStoreId, setLastActiveStoreId] = useState(activeStoreId);
  if (activeStoreId && activeStoreId !== lastActiveStoreId) {
    setLastActiveStoreId(activeStoreId);
    setSelectedStore(activeStoreId);
  }
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const filterStoreId = selectedStore === "all" ? null : selectedStore;
  const storeScope =
    availableStores && availableStores.length > 1
      ? filterStoreId
      : activeStoreId;

  const {
    data: users = [],
    isLoading,
    refetch: loadUsers,
  } = useUsers(storeScope);

  const {
    data: deletedUsers = [],
    isLoading: isDeletedLoading,
    refetch: loadDeletedUsers,
  } = useDeletedUsers(storeScope);

  const { update, restore } = useMutateUser();

  const filteredUsers = useMemo(() => {
    let result = users;
    if (roleFilter !== "all") {
      result = result.filter((u) => u.role === roleFilter);
    }
    if (statusFilter !== "all" && statusFilter !== "deleted") {
      result = result.filter((u) =>
        statusFilter === "active" ? u.is_active !== 0 : u.is_active === 0,
      );
    }
    if (search.trim()) {
      result = genericFuzzySearch(search, result, [
        "first_name",
        "last_name",
        "username",
      ]).results;
    }
    return result;
  }, [users, roleFilter, statusFilter, search]);

  // Seat-limit cap and the "Total Staff" stat must count every active account, not just the store-filtered `users` list, so…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-settings-staff-management-tsx-L78
  const { data: staffCount = 0 } = useQuery({
    ...queryKeys.staff.count(),
    queryFn: () => getStaffCount(),
  });

  // Dialog States
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [userToEdit, setUserToEdit] = useState<StaffListItem | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const handleOpenCreate = () => {
    setUserToEdit(null);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (user: StaffListItem) => {
    setUserToEdit(user);
    setIsFormOpen(true);
  };

  const handleDeactivateInitiate = (id: string, name: string) => {
    setDeactivateTarget({ id, name });
  };

  const handleDeleteInitiate = (id: string, name: string) => {
    setDeleteTarget({ id, name });
  };

  const handleReactivate = async (id: string) => {
    try {
      await update.mutateAsync({ id, data: { is_active: 1 } });
      toast.success("Staff account reactivated");
      void loadUsers();
    } catch (error) {
      console.error("Failed to reactivate user:", error);
      toast.error("Failed to reactivate staff account");
    }
  };

  const handleRecover = async (id: string, name: string) => {
    try {
      await restore.mutateAsync(id);
      toast.success(
        `Staff account "${name}" recovered as Inactive. Turn their sign-in back on from the Staff list when ready.`,
      );
      void loadUsers();
      void loadDeletedUsers();
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Failed to recover staff account";
      toast.error(msg);
    }
  };

  const handleDeletedSuccess = (targetId: string, name: string) => {
    toast.success(`Staff account "${name}" deleted. Past records remain preserved.`, {
      action: {
        label: "Undo",
        onClick: () => void handleRecover(targetId, name),
      },
    });
    void loadUsers();
    void loadDeletedUsers();
  };

  const handleExport = () => {
    const csv = buildStaffCsv(users);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `staff-list-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const branchOptions = availableStores && availableStores.length > 1 ? availableStores : [];
  const branchName = (storeId: string | null | undefined) =>
    storeId ? availableStores?.find((store) => store.id === storeId)?.name : "All branches";

  return (
    <Tabs variant="underline" value={activeTab} onValueChange={setActiveTab} className="gap-6">
      <div className={`${WRAP_ROW} items-start gap-4`}>
        <p className={`${WRAP_ROW_TEXT} max-w-xl text-sm text-muted-foreground`}>
          Everyone who can sign in to DumosRx.
          {staffCount >= maxStaffAccounts && (
            <span className="mt-1 block font-medium text-amber-700 dark:text-amber-300">
              You have reached your limit of {maxStaffAccounts} staff accounts on your current plan.{" "}
              {getUpgradeMessage("staff", "Upgrade your plan to add more.")}
            </span>
          )}
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={handleExport} disabled={users.length === 0}>
            Export
          </Button>
          <Button disabled={staffCount >= maxStaffAccounts} onClick={withRestriction(handleOpenCreate)}>
            <Plus className="h-4 w-4" />
            Add staff
          </Button>
        </div>
      </div>

      <TabsList>
        <TabsTrigger value="management">Staff</TabsTrigger>
        <TabsTrigger value="activities">Activity log</TabsTrigger>
      </TabsList>

      <TabsContent value="management" className="space-y-6">
        <section className={`${SETTINGS_CARD_SURFACE} overflow-hidden`}>
          <div className="p-4 border-b border-border space-y-3">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search by name or username"
              aria-label="Search staff"
              inputClassName="bg-muted border-transparent"
            />

            <div className="flex flex-wrap gap-2">
              {branchOptions.length > 0 && (
                <FilterPill
                  label="Branch"
                  value={selectedStore}
                  onValueChange={setSelectedStore}
                  options={[
                    { value: "all", label: "All" },
                    ...branchOptions.map((store) => ({ value: store.id, label: store.name })),
                  ]}
                />
              )}
              <FilterPill
                label="Role"
                value={roleFilter}
                onValueChange={setRoleFilter}
                options={[
                  { value: "all", label: "All" },
                  ...STAFF_ROLES.map((r) => ({ value: r.value, label: r.label })),
                ]}
              />
              <FilterPill
                label="Status"
                value={statusFilter}
                onValueChange={setStatusFilter}
                options={[
                  { value: "all", label: "All" },
                  { value: "active", label: "Active" },
                  { value: "inactive", label: "Disabled" },
                  { value: "deleted", label: `Deleted (${deletedUsers.length})` },
                ]}
              />
            </div>
          </div>

          {statusFilter === "deleted" ? (
            <div className="p-4">
              <DeletedStaffList
                users={deletedUsers}
                isLoading={isDeletedLoading}
                onRecover={(id, name) => void handleRecover(id, name)}
                isRecovering={restore.isPending}
              />
            </div>
          ) : (
            <StaffList
              users={filteredUsers}
              isLoading={isLoading}
              onEdit={handleOpenEdit}
              onDeactivate={handleDeactivateInitiate}
              onDelete={handleDeleteInitiate}
              onReactivate={(id) => void handleReactivate(id)}
              onAddStaff={withRestriction(handleOpenCreate)}
              branchName={branchName}
            />
          )}
        </section>

        <StaffFormDialog
          isOpen={isFormOpen}
          onOpenChange={setIsFormOpen}
          userToEdit={userToEdit}
          activeStoreId={activeStoreId}
          onSuccess={() => void loadUsers()}
        />

        <StaffDeactivateDialog
          target={deactivateTarget}
          onClose={() => setDeactivateTarget(null)}
          onSuccess={() => void loadUsers()}
        />

        <StaffDeleteDialog
          target={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onSuccess={handleDeletedSuccess}
        />
      </TabsContent>

      <TabsContent value="activities">
        <StaffActivitiesTab />
      </TabsContent>

    </Tabs>
  );
}
