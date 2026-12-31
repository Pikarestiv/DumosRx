import { KeyRound, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoRow, SectionCard } from "@/components/admin/stores/details/store-page-primitives";
import { ownerStoreId, useUserPermissions, type OpenUserDialog } from "@/hooks/use-user-menu-items";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AdminUserDetail } from "@/lib/types/admin";

export function UserSignInCard({ user, onDialog }: { user: AdminUserDetail; onDialog: OpenUserDialog }) {
  const can = useUserPermissions();
  const devices = user.sign_in?.devices;
  const showLink = can.canImpersonate && ownerStoreId(user) !== null;
  const lastSignedIn = user.sign_in ? user.sign_in.last_login_at : user.last_login_at;

  return (
    <SectionCard title="Signing in">
      <dl>
        <InfoRow label="Last signed in">{formatDateSafe(lastSignedIn, "dd/MM/yyyy HH:mm", "Never")}</InfoRow>
        {devices !== undefined && <InfoRow label="Signed in on">{devices === 1 ? "1 device" : `${devices} devices`}</InfoRow>}
      </dl>
      {(showLink || can.canResetPasswords) && (
        <div className="flex flex-col gap-2 border-t border-slate-100 px-5 py-4 sm:flex-row sm:px-6 dark:border-slate-800">
          {showLink && (
            <Button variant="outline" className="h-11 rounded-xl" onClick={() => onDialog(user, "sign-in")}>
              <Link2 className="h-4 w-4" aria-hidden />
              Get a sign-in link
            </Button>
          )}
          {can.canResetPasswords && (
            <Button variant="outline" className="h-11 rounded-xl" onClick={() => onDialog(user, "reset")}>
              <KeyRound className="h-4 w-4" aria-hidden />
              Reset password
            </Button>
          )}
        </div>
      )}
    </SectionCard>
  );
}
