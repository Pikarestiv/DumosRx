import { ToneText } from "@/components/admin/stores/list/store-list-cells";
import { isSelf, useUserPermissions } from "@/hooks/use-user-menu-items";
import { usePlatformRoleOptions } from "@/hooks/use-platform-role-options";
import { signedInSentence, signInLine } from "@/lib/admin/user-row-format";
import type { AdminUser } from "@/lib/types/admin";
import { looksAfterText, RoleChip, shortRoleSummary } from "./team-role";
import { SignInOffChip, SUB, UserNameLink } from "./user-list-cells";

export function TeamListCards({ users, onOpen }: { users: AdminUser[]; onOpen: (user: AdminUser) => void }) {
  const can = useUserPermissions();
  const options = usePlatformRoleOptions(can.isSuperAdmin);
  const now = new Date();
  return (
    <ul aria-label="Your team" className="divide-y divide-slate-200 dark:divide-slate-800">
      {users.map((user) => {
        const line = signInLine(user, now);
        const looksAfter = user.looks_after ? `, looks after ${looksAfterText(user.looks_after)}` : "";
        return (
          <li key={user.id} className="cursor-pointer space-y-1 p-4" onClick={() => onOpen(user)}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-lg">
                <UserNameLink user={user} onOpen={() => onOpen(user)} suffix={isSelf(user, can) ? "(you)" : undefined} />
                <SignInOffChip user={user} label="Removed" />
              </div>
              <RoleChip user={user} options={options} />
            </div>
            <span className={`block ${SUB} text-base`}>{shortRoleSummary(options, user)}</span>
            <ToneText line={{ text: `${signedInSentence(line)}${looksAfter}`, tone: line.tone }} className="text-base" />
          </li>
        );
      })}
    </ul>
  );
}
