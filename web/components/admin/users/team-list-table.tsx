import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isSelf, useUserPermissions } from "@/hooks/use-user-menu-items";
import { usePlatformRoleOptions } from "@/hooks/use-platform-role-options";
import { formatDateSafe } from "@/lib/utils/date-utils";
import { cn } from "@/lib/utils";
import { HEAD, type UserListProps } from "./owner-list-table";
import { looksAfterText, RoleChip, shortRoleSummary } from "./team-role";
import { SignInCell, SignInOffChip, SUB, UserNameLink } from "./user-list-cells";
import { UserRowMenu } from "./user-row-menu";

export function TeamListTable({ users, onOpen, onDialog }: UserListProps) {
  const can = useUserPermissions();
  const options = usePlatformRoleOptions(can.isSuperAdmin);
  const now = new Date();
  return (
    <Table>
      <TableHeader>
        <TableRow className="border-slate-200 hover:bg-transparent dark:border-slate-800">
          <TableHead scope="col" className={`${HEAD} pl-6`}>Name</TableHead>
          <TableHead scope="col" className={HEAD}>Role</TableHead>
          <TableHead scope="col" className={HEAD}>Looks after</TableHead>
          <TableHead scope="col" className={HEAD}>Last signed in</TableHead>
          <TableHead scope="col" className={`${HEAD} hidden lg:table-cell`}>Added</TableHead>
          <TableHead scope="col" className="h-12 w-14"><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((user) => {
          const self = isSelf(user, can);
          return (
            <TableRow key={user.id} className="cursor-pointer border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50" onClick={() => onOpen(user)}>
              <TableCell className="py-4 pl-6 align-top">
                <div className="flex flex-wrap items-center gap-2">
                  <UserNameLink user={user} onOpen={() => onOpen(user)} suffix={self ? "(you)" : undefined} />
                  <SignInOffChip user={user} label="Removed" />
                </div>
                <span className={`block ${SUB}`}>{user.email}</span>
              </TableCell>
              <TableCell className="py-4 align-top">
                <RoleChip user={user} options={options} />
                <span className={`mt-1 block ${SUB}`}>{shortRoleSummary(options, user)}</span>
              </TableCell>
              <TableCell className={cn("py-4 align-top", !user.looks_after && "text-slate-500 dark:text-slate-400")}>{looksAfterText(user.looks_after)}</TableCell>
              <TableCell className="py-4 align-top">
                <SignInCell user={user} now={now} />
              </TableCell>
              <TableCell className="hidden py-4 align-top tabular-nums lg:table-cell">{formatDateSafe(user.created_at, "dd/MM/yyyy", user.joinedAt ?? "")}</TableCell>
              <TableCell className="py-2 pr-6 align-top" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                {!self && <UserRowMenu user={user} onOpen={() => onOpen(user)} onDialog={onDialog} />}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
