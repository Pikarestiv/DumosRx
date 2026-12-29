import { 
  ShieldAlert, 
  Shield, 
  Store, 
  MoreVertical, 
  Eye, 
  Mail, 
  Lock, 
  Ban,
  Trash2,
  AlertTriangle,
  Gift,
  BadgeCheck,
  TimerOff
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AdminUser } from "@/lib/types/admin";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { adminUserDetailPath } from "@/lib/admin-routes";
import { ADMIN_ROW_MENU_PLACEMENT } from "@/lib/admin/row-menu-placement";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { useAdminAuthStore, checkHasPermission, checkIsSuperAdmin } from "@/lib/store/use-admin-auth-store";

interface UserTableProps {
  userList: AdminUser[];
  isLoading: boolean;
  error: unknown;
  refetch: () => void;
  setSelectedUser: (user: AdminUser) => void;
  router: AppRouterInstance;
  setIsNotifyDialogOpen: (val: boolean) => void;
  setIsResetDialogOpen: (val: boolean) => void;
  setIsDeactivateDialogOpen: (val: boolean) => void;
  setIsReactivateDialogOpen: (val: boolean) => void;
  setIsDeleteDialogOpen: (val: boolean) => void;
  setIsTrialDialogOpen: (val: boolean) => void;
  setIsActivatePlanDialogOpen: (val: boolean) => void;
  setIsEndTrialDialogOpen?: (val: boolean) => void;
}

export function UserTable({
  userList,
  isLoading,
  error,
  refetch,
  setSelectedUser,
  router,
  setIsNotifyDialogOpen,
  setIsResetDialogOpen,
  setIsDeactivateDialogOpen,
  setIsReactivateDialogOpen,
  setIsDeleteDialogOpen,
  setIsTrialDialogOpen,
  setIsActivatePlanDialogOpen,
  setIsEndTrialDialogOpen
}: UserTableProps) {
  const { user: viewerUser } = useAdminAuthStore();
  const canSendNotifications = checkHasPermission(viewerUser, "send_notifications");
  const canResetPasswords = checkHasPermission(viewerUser, "reset_user_passwords");
  const canManageAccountStatus = checkHasPermission(viewerUser, "manage_account_status");
  const canGrantTrials = checkHasPermission(viewerUser, "grant_trials");
  const canDeleteAccounts = checkIsSuperAdmin(viewerUser?.role);
  const openUser = (user: AdminUser) => router.push(adminUserDetailPath(user.id));

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-4">
        <ShieldAlert className="h-10 w-10 text-rose-500" />
        <p className="text-rose-500 font-bold">{error instanceof Error ? error.message : "Sync error"}</p>
        <Button onClick={() => refetch()} variant="outline">Retry</Button>
      </div>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
          <TableHead className="font-bold text-[10px] uppercase text-slate-400 pl-6 h-12">User Profile</TableHead>
          <TableHead className="font-bold text-[10px] uppercase text-slate-400 h-12">System Role</TableHead>
          <TableHead className="font-bold text-[10px] uppercase text-slate-400 h-12">Parent Store</TableHead>
          <TableHead className="font-bold text-[10px] uppercase text-slate-400 text-center h-12">Last signed in</TableHead>
          <TableHead className="font-bold text-[10px] uppercase text-slate-400 text-center h-12">Status</TableHead>
          <TableHead className="w-[80px] h-12"></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {userList.map((user) => (
          <TableRow
            key={user.id}
            className="border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 group transition-colors cursor-pointer"
            onClick={() => openUser(user)}
          >
            <TableCell className="pl-6 py-5">
              <div className="flex items-center gap-4">
                <div className={`h-10 w-10 rounded-xl ${user.role_slug === 'super_admin' ? 'bg-indigo-600 shadow-indigo-600/20' : 'bg-slate-100 dark:bg-slate-800'} border border-slate-200 dark:border-slate-700 flex items-center justify-center font-black ${user.role_slug === 'super_admin' ? 'text-white' : 'text-slate-400'} text-xs shadow-sm`}>
                  {user.name.charAt(0)}
                </div>
                <div className="flex flex-col">
                  <a
                    href={adminUserDetailPath(user.id)}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                      event.preventDefault();
                      openUser(user);
                    }}
                    className="font-bold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    {user.name}
                  </a>
                  <span className="text-[10px] font-mono text-slate-400 uppercase tracking-tighter">
                    {user.id} • {user.email}
                    {user.deletionRequested && (
                      <Badge variant="destructive" className="ml-2 h-4 text-[8px] py-0 px-1 items-center gap-1">
                        <AlertTriangle className="h-2 w-2" />
                        Deletion Requested
                      </Badge>
                    )}
                  </span>
                </div>
              </div>
            </TableCell>
            <TableCell>
              <Badge variant="outline" className={
                user.role_slug === 'super_admin' ? 'bg-indigo-500/10 text-indigo-500 border-indigo-500/20 font-black' :
                user.role_slug === 'admin' ? 'bg-blue-500/10 text-blue-500 border-blue-500/20 font-black' :
                'bg-slate-500/10 text-slate-500 border-slate-500/20 font-bold'
              }>
                <Shield className="h-3 w-3 mr-1.5" />
                {user.role}
              </Badge>
            </TableCell>
            <TableCell>
              <div className="flex items-center gap-2">
                <Store className="h-3 w-3 text-slate-400" />
                <span className="font-bold text-sm text-slate-600 dark:text-slate-300">{user.store}</span>
              </div>
            </TableCell>
            <TableCell className="text-center">
                <div className="flex flex-col items-center">
                    <span className="text-xs font-black text-slate-500">{user.lastActive}</span>
                    <span className="text-[9px] text-slate-400 font-medium">Joined {formatDateSafe(user.created_at, "dd/MM/yyyy HH:mm", user.joinedAt ?? "N/A")}</span>
                </div>
            </TableCell>
            <TableCell className="text-center">
              <Badge className={
                user.status === 'Active' ? 'bg-emerald-500 hover:bg-emerald-600' :
                user.status === 'Suspended' ? 'bg-rose-500 hover:bg-rose-600' :
                'bg-slate-400 hover:bg-slate-500'
              }>
                {user.status}
              </Badge>
            </TableCell>
            <TableCell
              className="pr-6"
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="hover:bg-indigo-50 dark:hover:bg-indigo-500/10">
                    <MoreVertical className="h-4 w-4 text-slate-400" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" {...ADMIN_ROW_MENU_PLACEMENT} className="w-60 p-2 rounded-2xl shadow-xl border-slate-200 dark:border-slate-800">
                  <DropdownMenuLabel className="text-[10px] uppercase tracking-widest text-slate-400 px-3 py-2">User Actions</DropdownMenuLabel>
                  <DropdownMenuItem 
                    className="rounded-xl px-3 py-2.5 cursor-pointer gap-3 font-bold"
                    onClick={() => openUser(user)}
                  >
                    <Eye className="h-4 w-4 text-indigo-500" />
                    View Detailed Profile
                  </DropdownMenuItem>
                  {canSendNotifications && (
                    <DropdownMenuItem
                      className="rounded-xl px-3 py-2.5 cursor-pointer gap-3 font-bold"
                      onClick={() => {
                        setSelectedUser(user);
                        setIsNotifyDialogOpen(true);
                      }}
                    >
                      <Mail className="h-4 w-4 text-blue-500" />
                      Send Notification
                    </DropdownMenuItem>
                  )}
                  {canResetPasswords && (
                    <DropdownMenuItem
                      className="rounded-xl px-3 py-2.5 cursor-pointer gap-3 font-bold"
                      onClick={() => {
                        setSelectedUser(user);
                        setIsResetDialogOpen(true);
                      }}
                    >
                      <Lock className="h-4 w-4 text-amber-500" />
                      Force Password Reset
                    </DropdownMenuItem>
                  )}

                  {canGrantTrials && (user.role_slug === 'store_owner' || user.role_slug === 'admin') && (
                    <DropdownMenuItem 
                      className="rounded-xl px-3 py-2.5 cursor-pointer gap-3 font-bold"
                      onClick={() => {
                        setSelectedUser(user);
                        setIsTrialDialogOpen(true);
                      }}
                    >
                      <Gift className="h-4 w-4 text-emerald-500" />
                      Grant Free Trial
                    </DropdownMenuItem>
                  )}

                  {canGrantTrials && (user.role_slug === 'store_owner' || user.role_slug === 'admin') && (
                    <DropdownMenuItem
                      className="rounded-xl px-3 py-2.5 cursor-pointer gap-3 font-bold"
                      onClick={() => {
                        setSelectedUser(user);
                        setIsActivatePlanDialogOpen(true);
                      }}
                    >
                      <BadgeCheck className="h-4 w-4 text-emerald-500" />
                      Activate Paid Plan
                    </DropdownMenuItem>
                  )}

                  {canGrantTrials && user.on_trial && setIsEndTrialDialogOpen && (
                    <DropdownMenuItem
                      className="rounded-xl px-3 py-2.5 cursor-pointer gap-3 font-bold"
                      onClick={() => {
                        setSelectedUser(user);
                        setIsEndTrialDialogOpen(true);
                      }}
                    >
                      <TimerOff className="h-4 w-4 text-rose-500" />
                      End Free Trial
                    </DropdownMenuItem>
                  )}

                  <DropdownMenuSeparator className="my-2 bg-slate-100 dark:bg-slate-800" />
                  
                  {canManageAccountStatus &&
                    (user.status === 'Inactive' || user.status === 'Suspended' ? (
                      <DropdownMenuItem
                        className="rounded-xl px-3 py-2.5 cursor-pointer gap-3 font-bold text-emerald-500 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 transition-colors"
                        onClick={() => {
                          setSelectedUser(user);
                          setIsReactivateDialogOpen(true);
                        }}
                      >
                        <Shield className="h-4 w-4" />
                        Reactivate Account
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem
                        className="rounded-xl px-3 py-2.5 cursor-pointer gap-3 font-bold text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors"
                        onClick={() => {
                          setSelectedUser(user);
                          setIsDeactivateDialogOpen(true);
                        }}
                      >
                        <Ban className="h-4 w-4" />
                        Deactivate Account
                      </DropdownMenuItem>
                    ))}

                  {canDeleteAccounts && user.can_delete !== false && (
                    <DropdownMenuItem
                      className="rounded-xl px-3 py-2.5 cursor-pointer gap-3 font-bold text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors mt-1"
                      onClick={() => {
                        setSelectedUser(user);
                        setIsDeleteDialogOpen(true);
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete Account
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </TableCell>
          </TableRow>
        ))}
        {userList.length === 0 && !isLoading && (
          <TableRow>
            <TableCell colSpan={6} className="text-center py-20 text-slate-400 font-medium">
              <div className="flex flex-col items-center gap-2">
                 <ShieldAlert className="h-10 w-10 opacity-20" />
                 <span>No users found matching your search</span>
              </div>
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}
