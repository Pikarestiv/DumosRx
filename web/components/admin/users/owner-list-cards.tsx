import { ToneText } from "@/components/admin/stores/list/store-list-cells";
import { ownerStoreLine, signedInSentence, signInLine } from "@/lib/admin/user-row-format";
import type { AdminUser } from "@/lib/types/admin";
import { SignInOffChip, SUB, UserNameLink, WhatsAppIconLink } from "./user-list-cells";

export function OwnerListCards({ users, onOpen }: { users: AdminUser[]; onOpen: (user: AdminUser) => void }) {
  const now = new Date();
  return (
    <ul aria-label="Store owners" className="divide-y divide-slate-200 dark:divide-slate-800">
      {users.map((user) => {
        const line = signInLine(user, now);
        return (
          <li key={user.id} className="flex cursor-pointer items-center justify-between gap-3 p-4" onClick={() => onOpen(user)}>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-lg">
                <UserNameLink user={user} onOpen={() => onOpen(user)} />
                <SignInOffChip user={user} />
              </div>
              <span className={`block ${SUB} text-base`}>{ownerStoreLine(user, now).name ?? "No store"}</span>
              <ToneText line={{ text: signedInSentence(line), tone: line.tone }} className="text-base" />
            </div>
            <WhatsAppIconLink user={user} />
          </li>
        );
      })}
    </ul>
  );
}
