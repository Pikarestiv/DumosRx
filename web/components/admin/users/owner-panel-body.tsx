import { SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { OpenUserDialog } from "@/hooks/use-user-menu-items";
import type { AdminUserDetail } from "@/lib/types/admin";

export function OwnerPanelBody({ user }: { user: AdminUserDetail; onDialog: OpenUserDialog }) {
  return (
    <div className="border-b border-slate-200 bg-white px-5 py-5 sm:px-8 dark:border-slate-800 dark:bg-slate-900">
      <SheetTitle className="pr-10 text-2xl font-bold text-slate-900 dark:text-white">{user.name}</SheetTitle>
      <SheetDescription className="text-base text-slate-500 dark:text-slate-400">
        Store owner, joined {formatDateSafe(user.created_at, "dd/MM/yyyy", user.joinedAt ?? "")}
      </SheetDescription>
    </div>
  );
}
