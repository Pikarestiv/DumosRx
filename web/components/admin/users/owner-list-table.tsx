import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToneText } from "@/components/admin/stores/list/store-list-cells";
import { ownerStoreLine } from "@/lib/admin/user-row-format";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { OpenUserDialog } from "@/hooks/use-user-menu-items";
import type { AdminUser } from "@/lib/types/admin";
import { SignInCell, SignInOffChip, SUB, UserNameLink, WhatsAppIconLink } from "./user-list-cells";
import { UserRowMenu } from "./user-row-menu";

export interface UserListProps {
  users: AdminUser[];
  onOpen: (user: AdminUser) => void;
  onDialog: OpenUserDialog;
}

export const HEAD = "h-12 text-sm font-medium text-slate-500 dark:text-slate-400";

export function OwnerListTable({ users, onOpen, onDialog }: UserListProps) {
  const now = new Date();
  return (
    <Table>
      <TableHeader>
        <TableRow className="border-slate-200 hover:bg-transparent dark:border-slate-800">
          <TableHead scope="col" className={`${HEAD} pl-6`}>Owner</TableHead>
          <TableHead scope="col" className={HEAD}>Phone</TableHead>
          <TableHead scope="col" className={HEAD}>Store</TableHead>
          <TableHead scope="col" className={HEAD}>Last signed in</TableHead>
          <TableHead scope="col" className={`${HEAD} hidden lg:table-cell`}>Joined</TableHead>
          <TableHead scope="col" className="h-12 w-14"><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((user) => {
          const store = ownerStoreLine(user, now);
          return (
            <TableRow key={user.id} className="cursor-pointer border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50" onClick={() => onOpen(user)}>
              <TableCell className="py-4 pl-6 align-top">
                <div className="flex flex-wrap items-center gap-2">
                  <UserNameLink user={user} onOpen={() => onOpen(user)} />
                  <SignInOffChip user={user} />
                </div>
                <span className={`block ${SUB}`}>{user.email}</span>
              </TableCell>
              <TableCell className="py-4 align-top">
                <div className="flex items-center gap-1 tabular-nums">
                  {user.phone ? <span>{user.phone}</span> : <span className={SUB}>Not added</span>}
                  <WhatsAppIconLink user={user} />
                </div>
              </TableCell>
              <TableCell className="py-4 align-top">
                {store.name ? <span className="block text-slate-900 dark:text-slate-100">{store.name}</span> : <span className={SUB}>No store</span>}
                <ToneText line={store.status} />
              </TableCell>
              <TableCell className="py-4 align-top">
                <SignInCell user={user} now={now} />
              </TableCell>
              <TableCell className="hidden py-4 align-top tabular-nums lg:table-cell">{formatDateSafe(user.created_at, "dd/MM/yyyy", user.joinedAt ?? "")}</TableCell>
              <TableCell className="py-2 pr-6 align-top" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                <UserRowMenu user={user} onOpen={() => onOpen(user)} onDialog={onDialog} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
