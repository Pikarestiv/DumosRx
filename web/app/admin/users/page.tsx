"use client";

import { Suspense, useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AdminSkeleton } from "@/components/admin/admin-skeleton";
import { AddToTeamDialog } from "@/components/admin/users/add-to-team-dialog";
import { BulkNotifyDialog } from "@/components/admin/users/bulk-notify-dialog";
import { OwnerListCards } from "@/components/admin/users/owner-list-cards";
import { OwnerListTable } from "@/components/admin/users/owner-list-table";
import { OwnerListToolbar } from "@/components/admin/users/owner-list-toolbar";
import { TeamListCards } from "@/components/admin/users/team-list-cards";
import { TeamListTable } from "@/components/admin/users/team-list-table";
import { UserDialogHost, type UserDialogTarget } from "@/components/admin/users/user-dialog-host";
import { UserPagination } from "@/components/admin/users/user-pagination";
import { UserPanel } from "@/components/admin/users/user-panel";
import { UsersHeader } from "@/components/admin/users/users-header";
import { UsersTabs } from "@/components/admin/users/users-tabs";
import { useUserPermissions } from "@/hooks/use-user-menu-items";
import { useUsersUrl } from "@/hooks/use-users-url";
import { useAdminUsers, useBulkNotifyUsersMutation, USERS_PER_PAGE } from "@/lib/api/admin-hooks-users";
import { listExportError } from "@/lib/admin-list-export";
import { exportAllUsers } from "@/lib/admin-user-export";
import type { AdminUser } from "@/lib/types/admin";

const plural = (count: number, noun: string) => `${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"}`;

function UsersDirectory() {
  const can = useUserPermissions();
  const { state, searchInput, setSearchInput, update } = useUsersUrl();
  const tab = can.isSuperAdmin ? state.tab : "owners";
  const owners = tab === "owners";
  const accountType = owners ? "owners" : "platform";
  const search = owners ? state.search : "";
  const signedIn = owners ? state.signedIn : "";
  const { data, isLoading, isPlaceholderData, error, refetch } = useAdminUsers(state.page, search, "", accountType, {
    signedIn,
    perPage: USERS_PER_PAGE,
    keepPreviousWithinType: true,
  });
  const [target, setTarget] = useState<UserDialogTarget | null>(null);
  const [messagingAll, setMessagingAll] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const bulkNotify = useBulkNotifyUsersMutation();

  const users = data?.data ?? [];
  const meta = data?.meta;
  const openUser = (user: AdminUser) => update({ user: user.id });
  const openDialog = (user: AdminUser, dialog: UserDialogTarget["dialog"]) => setTarget({ user, dialog });

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const count = await exportAllUsers({ search, accountType, signedIn });
      if (count === 0) toast.error("Nothing to export yet", { description: "No owner matches these filters." });
    } catch (exportError) {
      toast.error(listExportError(exportError));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <UsersHeader
        tab={tab}
        canMessageAll={can.canNotify}
        messageDisabled={isPlaceholderData || !meta}
        canExport={can.isSuperAdmin}
        canAdd={can.isSuperAdmin}
        isExporting={isExporting}
        onMessageAll={() => setMessagingAll(true)}
        onExport={() => void handleExport()}
        onAdd={() => update({ tab: "team", add: true })}
      />
      <UsersTabs value={tab} counts={{ owners: meta?.counts?.owners, team: meta?.counts?.platform }} showTeam={can.isSuperAdmin} onChange={(next) => update({ tab: next, user: null })}>
        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          {owners && (
            <OwnerListToolbar
              search={searchInput}
              onSearchChange={setSearchInput}
              signedIn={state.signedIn}
              onSignedInChange={(next) => update({ signedIn: next })}
              counts={meta?.counts}
            />
          )}
          {isLoading && !data ? (
            <div role="status" className="flex justify-center py-20">
              <Loader2 className="h-8 w-8 animate-spin text-indigo-500" aria-label="Loading" />
            </div>
          ) : error ? (
            <div role="alert" className="flex flex-col items-center justify-center gap-4 py-20">
              <ShieldAlert className="h-10 w-10 text-rose-500" aria-hidden />
              <p className="font-bold text-rose-600 dark:text-rose-400">The users could not be loaded.</p>
              <Button variant="outline" onClick={() => void refetch()}>Retry</Button>
            </div>
          ) : users.length === 0 ? (
            <p className="py-20 text-center text-slate-500 dark:text-slate-400">{owners ? "No owner matches." : "No one on your team yet."}</p>
          ) : (
            <>
              <div className="md:hidden">
                {owners ? <OwnerListCards users={users} onOpen={openUser} /> : <TeamListCards users={users} onOpen={openUser} />}
              </div>
              <div className="hidden md:block">
                {owners ? <OwnerListTable users={users} onOpen={openUser} onDialog={openDialog} /> : <TeamListTable users={users} onOpen={openUser} onDialog={openDialog} />}
              </div>
            </>
          )}
          {owners && meta && users.length > 0 && (
            <p className="border-t border-slate-200 px-6 py-4 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">{plural(meta.total, "owner")}</p>
          )}
          <UserPagination userMeta={meta} handlePageChange={(page) => update({ page })} />
        </div>
      </UsersTabs>

      <UserPanel userId={state.user} onClose={() => update({ user: null })} onDialog={openDialog} />
      <UserDialogHost target={target} onClose={() => setTarget(null)} />
      {can.isSuperAdmin && <AddToTeamDialog open={state.add} onOpenChange={(open) => !open && update({ add: false })} />}
      <BulkNotifyDialog
        isOpen={messagingAll}
        onOpenChange={setMessagingAll}
        recipientCount={meta?.total ?? 0}
        filters={{ account_type: "owners", search: search || undefined, signed_in: signedIn || undefined }}
        bulkNotifyMutation={bulkNotify}
      />
    </div>
  );
}

export default function UsersPage() {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      <UsersDirectory />
    </Suspense>
  );
}
